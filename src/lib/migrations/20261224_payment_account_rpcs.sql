-- Business Settings Slice 06C/06D — account-aware payment RPCs.
-- QA first: tradeos-test (ref rtfowunsyrdygyvubnvs), verify, then production.
-- Requires 20261224_payment_posting_foundation.sql (06B columns/guards).
-- create/edit_payment_atomic gain optional account params (defaults null =
-- Cash/legacy, old clients keep working). Fingerprint includes the account
-- selection so a retry with a different account is not a silent replay.
-- Bodies are production_phase17 verbatim apart from the account fields.
-- Old signatures are dropped to avoid PostgREST overload ambiguity.

create or replace function public.create_payment_atomic(
  p_request_key uuid,
  p_kind text,
  p_party_id uuid,
  p_amount numeric,
  p_payment_date date default null,
  p_payment_method text default 'cash',
  p_notes text default null,
  p_allocations jsonb default '[]'::jsonb,
  p_reference text default null,
  p_payment_account_id uuid default null,
  p_account_currency text default null,
  p_account_amount numeric default null,
  p_exchange_rate numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_party_name text;
  v_previous_balance numeric;
  v_payment_id uuid;
  v_fingerprint text;
  v_existing_id uuid;
  v_existing_fingerprint text;
  v_existing_actor uuid;
  v_alloc jsonb;
  v_alloc_invoice uuid;
  v_alloc_amount numeric;
  v_alloc_total numeric := 0;
  v_allocated numeric := 0;
  v_seen uuid[] := '{}';
  v_invoice record;
  v_invoice_total numeric;
  v_line_total numeric;
  v_returned numeric;
  v_explicit numeric;
  v_remaining_after numeric;
  v_fallback numeric;
  v_remaining numeric;
  v_requested numeric;
  v_pool numeric;
begin
  if v_actor is null or p_request_key is null or p_party_id is null then
    raise exception 'Authenticated actor, request key, and party are required' using errcode = '22023';
  end if;
  if p_kind not in ('customer', 'supplier') then
    raise exception 'Payment kind must be customer or supplier' using errcode = '22023';
  end if;

  select p.organization_id into v_org
  from public.profiles p
  where p.id = v_actor and p.is_active is distinct from false;
  if v_org is null or not public.payments_tool_allowed_for(v_org, p_kind, 'create') then
    raise exception 'Payments permission is required' using errcode = '42501';
  end if;

  if p_amount is null or p_amount::text in ('NaN', 'Infinity', '-Infinity')
    or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Payment amount must be a positive amount with at most two decimals' using errcode = '22023';
  end if;
  if p_payment_method not in ('cash', 'bank', 'card', 'other') then
    raise exception 'Invalid payment_method' using errcode = '22023';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception 'Payment allocations must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_allocations) > 500 then
    raise exception 'A payment may allocate at most 500 invoices' using errcode = '22023';
  end if;

  v_fingerprint := md5(jsonb_build_object(
    'kind', p_kind, 'party_id', p_party_id, 'amount', p_amount,
    'payment_date', p_payment_date, 'method', p_payment_method,
    'notes', p_notes, 'allocations', p_allocations, 'reference', p_reference,
    'payment_account_id', p_payment_account_id, 'account_currency', p_account_currency,
    'account_amount', p_account_amount, 'exchange_rate', p_exchange_rate
  )::text);
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_kind || ':' || p_request_key::text, 0));
  if p_kind = 'customer' then
    select id, request_fingerprint, created_by_profile_id
      into v_existing_id, v_existing_fingerprint, v_existing_actor
      from public.customer_payments
      where organization_id = v_org and request_key = p_request_key;
  else
    select id, request_fingerprint, created_by_profile_id
      into v_existing_id, v_existing_fingerprint, v_existing_actor
      from public.supplier_payments
      where organization_id = v_org and request_key = p_request_key;
  end if;
  if found then
    if v_existing_actor is distinct from v_actor then
      raise exception 'Request key belongs to another actor' using errcode = '42501';
    end if;
    if v_existing_fingerprint is distinct from v_fingerprint then
      raise exception 'Request key was already used for a different payment' using errcode = '22023';
    end if;
    return public.payment_atomic_result(p_kind, v_existing_id, true);
  end if;

  -- Lock the party row: same-business check + serializes concurrent
  -- payments for the same party (balance updates cannot be lost).
  -- The stored balance BEFORE this payment is captured so a later void
  -- can restore it exactly.
  if p_kind = 'customer' then
    select customer_name, coalesce(outstanding_balance, 0)
      into v_party_name, v_previous_balance from public.customers
    where id = p_party_id and organization_id = v_org
      and is_active is distinct from false
    for update;
    if not found then raise exception 'Customer is unavailable in this organization' using errcode = '22023'; end if;
  else
    select supplier_name, coalesce(outstanding_balance, 0)
      into v_party_name, v_previous_balance from public.suppliers
    where id = p_party_id and organization_id = v_org
      and is_active is distinct from false
    for update;
    if not found then raise exception 'Supplier is unavailable in this organization' using errcode = '22023'; end if;
  end if;

  -- Validate every allocation: shape, scale, duplicates, total, and that
  -- the invoice belongs to this party in this organization.
  for v_alloc in select value from jsonb_array_elements(p_allocations) loop
    if jsonb_typeof(v_alloc) is distinct from 'object' then
      raise exception 'Invalid payment allocation' using errcode = '22023';
    end if;
    v_alloc_invoice := (v_alloc->>'invoice_id')::uuid;
    v_alloc_amount := (v_alloc->>'amount')::numeric;
    if v_alloc_invoice is null or v_alloc_amount is null
      or v_alloc_amount::text in ('NaN', 'Infinity', '-Infinity')
      or v_alloc_amount < 0 or v_alloc_amount <> round(v_alloc_amount, 2) then
      raise exception 'Invalid payment allocation: amounts must be non-negative with at most two decimals' using errcode = '22023';
    end if;
    if v_alloc_invoice = any(v_seen) then
      raise exception 'Duplicate allocation for the same invoice' using errcode = '22023';
    end if;
    v_seen := array_append(v_seen, v_alloc_invoice);
    v_alloc_total := v_alloc_total + v_alloc_amount;
    if p_kind = 'customer' then
      perform 1 from public.sales_transactions st
      where st.id = v_alloc_invoice and st.organization_id = v_org
        and st.customer_id = p_party_id and st.payment_type = 'credit'
        and st.status not in ('cancelled', 'void');
      if not found then raise exception 'Allocated invoice is unavailable for this payment' using errcode = '22023'; end if;
    else
      perform 1 from public.purchase_transactions pt
      where pt.id = v_alloc_invoice and pt.organization_id = v_org
        and pt.supplier_id = p_party_id;
      if not found then raise exception 'Allocated purchase is unavailable for this payment' using errcode = '22023'; end if;
    end if;
  end loop;
  if v_alloc_total > p_amount then
    raise exception 'Allocations exceed the payment amount' using errcode = '22023';
  end if;

  -- Remaining-balance validation, using the same derivation the UI uses:
  -- returns offset first, explicit allocations second, the unallocated
  -- payment pool FIFO oldest-first. The pool is computed BEFORE this
  -- payment is inserted, so the new payment never funds itself.
  -- Voided payments (phase 15) are excluded from the pool and from the
  -- explicit allocations: a voided payment covers nothing.
  if p_kind = 'customer' then
    select greatest(
      coalesce((select sum(cp.amount) from public.customer_payments cp
        where cp.organization_id = v_org and cp.customer_id = p_party_id and cp.voided_at is null), 0)
      - coalesce((select sum(a.amount) from public.customer_payment_allocations a
        join public.sales_transactions st on st.id = a.sales_transaction_id
        where a.organization_id = v_org and st.organization_id = v_org and st.customer_id = p_party_id
          and not exists (select 1 from public.customer_payments cp2 where cp2.id = a.customer_payment_id and cp2.voided_at is not null)), 0),
      0
    ) into v_pool;

    for v_invoice in
      select st.id, st.total_amount, st.discount_amount, st.tax_amount,
        coalesce(st.sale_date, st.created_at::date) as sort_date, st.created_at
      from public.sales_transactions st
      where st.organization_id = v_org and st.customer_id = p_party_id
        and st.payment_type = 'credit' and st.status not in ('cancelled', 'void')
      order by coalesce(st.sale_date, st.created_at::date), st.created_at, st.id
    loop
      v_invoice_total := coalesce(v_invoice.total_amount, 0);
      if v_invoice_total <= 0 then
        select coalesce(sum(si.quantity * si.selling_price - si.discount), 0)
          into v_line_total from public.sales_items si
          where si.sales_transaction_id = v_invoice.id;
        v_invoice_total := greatest(0, v_line_total - coalesce(v_invoice.discount_amount, 0))
          + coalesce(v_invoice.tax_amount, 0);
      end if;
      select coalesce(sum(greatest(0, (
        select coalesce(sum(sri.quantity * sri.unit_price - sri.discount), 0)
        from public.sales_return_items sri where sri.sales_return_id = sr.id
      ))), 0) into v_returned
      from public.sales_returns sr
      where sr.sales_transaction_id = v_invoice.id and sr.organization_id = v_org
        and sr.status <> 'cancelled';
      select coalesce(sum(a.amount), 0) into v_explicit
      from public.customer_payment_allocations a
      where a.organization_id = v_org and a.sales_transaction_id = v_invoice.id
        and not exists (select 1 from public.customer_payments cp2 where cp2.id = a.customer_payment_id and cp2.voided_at is not null);
      v_remaining_after := greatest(0, v_invoice_total - v_returned - v_explicit);
      v_fallback := least(v_pool, v_remaining_after);
      v_remaining := v_remaining_after - v_fallback;
      v_pool := greatest(0, v_pool - v_fallback);
      select coalesce((select (value->>'amount')::numeric
        from jsonb_array_elements(p_allocations)
        where (value->>'invoice_id')::uuid = v_invoice.id), 0) into v_requested;
      if v_requested > v_remaining then
        raise exception 'Allocation exceeds the invoice remaining balance' using errcode = '22023';
      end if;
    end loop;
  else
    select greatest(
      coalesce((select sum(sp.amount) from public.supplier_payments sp
        where sp.organization_id = v_org and sp.supplier_id = p_party_id and sp.voided_at is null), 0)
      - coalesce((select sum(a.amount) from public.supplier_payment_allocations a
        join public.purchase_transactions pt on pt.id = a.purchase_transaction_id
        where a.organization_id = v_org and pt.organization_id = v_org and pt.supplier_id = p_party_id
          and not exists (select 1 from public.supplier_payments sp2 where sp2.id = a.supplier_payment_id and sp2.voided_at is not null)), 0),
      0
    ) into v_pool;

    for v_invoice in
      select pt.id, pt.purchase_date, pt.created_at
      from public.purchase_transactions pt
      where pt.organization_id = v_org and pt.supplier_id = p_party_id
      order by pt.created_at, pt.id
    loop
      -- The UI totals a purchase from its lines (quantity x price), not
      -- from the stored total, so the RPC uses the same derivation.
      select coalesce(sum(pi.quantity * pi.purchase_price), 0)
        into v_invoice_total from public.purchase_items pi
        where pi.purchase_transaction_id = v_invoice.id and pi.organization_id = v_org;
      select coalesce(sum(greatest(0, (
        select coalesce(sum(pri.quantity * pri.unit_price), 0)
        from public.purchase_return_items pri where pri.purchase_return_id = pr.id
      ))), 0) into v_returned
      from public.purchase_returns pr
      where pr.purchase_transaction_id = v_invoice.id and pr.organization_id = v_org
        and pr.status <> 'cancelled';
      select coalesce(sum(a.amount), 0) into v_explicit
      from public.supplier_payment_allocations a
      where a.organization_id = v_org and a.purchase_transaction_id = v_invoice.id
        and not exists (select 1 from public.supplier_payments sp2 where sp2.id = a.supplier_payment_id and sp2.voided_at is not null);
      v_remaining_after := greatest(0, v_invoice_total - v_returned - v_explicit);
      v_fallback := least(v_pool, v_remaining_after);
      v_remaining := v_remaining_after - v_fallback;
      v_pool := greatest(0, v_pool - v_fallback);
      select coalesce((select (value->>'amount')::numeric
        from jsonb_array_elements(p_allocations)
        where (value->>'invoice_id')::uuid = v_invoice.id), 0) into v_requested;
      if v_requested > v_remaining then
        raise exception 'Allocation exceeds the purchase remaining balance' using errcode = '22023';
      end if;
    end loop;
  end if;

  if p_kind = 'customer' then
    insert into public.customer_payments (
      organization_id, customer_id, amount, payment_date, payment_method, notes,
      request_key, request_fingerprint, created_by_profile_id, reference,
      payment_account_id, account_currency, account_amount, exchange_rate
    ) values (
      v_org, p_party_id, p_amount, p_payment_date, p_payment_method, p_notes,
      p_request_key, v_fingerprint, v_actor, nullif(p_reference, ''),
      p_payment_account_id, p_account_currency, p_account_amount, p_exchange_rate
    ) returning id into v_payment_id;
  else
    insert into public.supplier_payments (
      organization_id, supplier_id, amount, payment_date, payment_method, notes,
      request_key, request_fingerprint, created_by_profile_id, reference,
      payment_account_id, account_currency, account_amount, exchange_rate
    ) values (
      v_org, p_party_id, p_amount, p_payment_date, p_payment_method, p_notes,
      p_request_key, v_fingerprint, v_actor, nullif(p_reference, ''),
      p_payment_account_id, p_account_currency, p_account_amount, p_exchange_rate
    ) returning id into v_payment_id;
  end if;

  for v_alloc in select value from jsonb_array_elements(p_allocations) loop
    v_alloc_invoice := (v_alloc->>'invoice_id')::uuid;
    v_alloc_amount := (v_alloc->>'amount')::numeric;
    if v_alloc_amount > 0 then
      if p_kind = 'customer' then
        insert into public.customer_payment_allocations (
          organization_id, customer_payment_id, sales_transaction_id, amount
        ) values (v_org, v_payment_id, v_alloc_invoice, v_alloc_amount);
      else
        insert into public.supplier_payment_allocations (
          organization_id, supplier_payment_id, purchase_transaction_id, amount
        ) values (v_org, v_payment_id, v_alloc_invoice, v_alloc_amount);
      end if;
      v_allocated := v_allocated + v_alloc_amount;
    end if;
  end loop;

  -- The stored outstanding balance falls by the full payment amount
  -- (collections-path rule), floored at 0. The displayed balance already
  -- falls by the same amount through allocations + pool, so this removes
  -- the divergence between the two instead of creating a new rule.
  if p_kind = 'customer' then
    update public.customers
    set outstanding_balance = greatest(0, coalesce(outstanding_balance, 0) - p_amount),
        updated_at = now()
    where id = p_party_id and organization_id = v_org;
    insert into public.audit_logs (
      organization_id, actor_profile_id, action, entity_type, entity_id,
      entity_label, description, new_values
    ) values (
      v_org, v_actor, case when v_allocated > 0 then 'allocated' else 'created' end,
      'customer_payment', v_payment_id, v_party_name,
      case when v_allocated > 0
        then 'Created customer payment with allocations for ' || v_party_name
        else 'Created customer payment for ' || v_party_name end,
      jsonb_build_object('customer_id', p_party_id, 'amount', p_amount,
        'payment_method', p_payment_method, 'payment_date', p_payment_date,
        'notes', p_notes, 'allocations', p_allocations, 'request_key', p_request_key,
        'reference', p_reference, 'previous_outstanding_balance', v_previous_balance)
    );
  else
    update public.suppliers
    set outstanding_balance = greatest(0, coalesce(outstanding_balance, 0) - p_amount),
        updated_at = now()
    where id = p_party_id and organization_id = v_org;
    insert into public.audit_logs (
      organization_id, actor_profile_id, action, entity_type, entity_id,
      entity_label, description, new_values
    ) values (
      v_org, v_actor, case when v_allocated > 0 then 'allocated' else 'created' end,
      'supplier_payment', v_payment_id, v_party_name,
      case when v_allocated > 0
        then 'Created supplier payment with allocations for ' || v_party_name
        else 'Created supplier payment for ' || v_party_name end,
      jsonb_build_object('supplier_id', p_party_id, 'amount', p_amount,
        'payment_method', p_payment_method, 'payment_date', p_payment_date,
        'notes', p_notes, 'allocations', p_allocations, 'request_key', p_request_key,
        'reference', p_reference, 'previous_outstanding_balance', v_previous_balance)
    );
  end if;

  return public.payment_atomic_result(p_kind, v_payment_id, false);
end;
$$;
revoke all on function public.create_payment_atomic(uuid,text,uuid,numeric,date,text,text,jsonb,text,uuid,text,numeric,numeric) from public, anon;
grant execute on function public.create_payment_atomic(uuid,text,uuid,numeric,date,text,text,jsonb,text,uuid,text,numeric,numeric) to authenticated;


create or replace function public.edit_payment_atomic(
  p_request_key uuid,
  p_kind text,
  p_payment_id uuid,
  p_party_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_notes text default null,
  p_allocations jsonb default '[]'::jsonb,
  p_reference text default null,
  p_payment_account_id uuid default null,
  p_account_currency text default null,
  p_account_amount numeric default null,
  p_exchange_rate numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_fingerprint text;
  v_existing_fp text;
  v_existing_key uuid;
  v_old_party_id uuid;
  v_old_amount numeric;
  v_old_method text;
  v_old_date date;
  v_old_notes text;
  v_old_reference text;
  v_voided_at timestamptz;
  v_party_name text;
  v_old_party_name text;
  v_previous numeric;
  v_restored_from text;
  v_stored numeric;
  v_new_party_stored numeric;
  v_old_party_stored numeric;
  v_restore numeric;
  v_new_stored numeric;
  v_alloc jsonb;
  v_alloc_invoice uuid;
  v_alloc_amount numeric;
  v_alloc_total numeric := 0;
  v_allocated numeric := 0;
  v_seen uuid[] := '{}';
  v_invoice record;
  v_invoice_total numeric;
  v_line_total numeric;
  v_returned numeric;
  v_explicit numeric;
  v_remaining_after numeric;
  v_fallback numeric;
  v_remaining numeric;
  v_requested numeric;
  v_pool numeric;
begin
  if v_actor is null or p_request_key is null or p_payment_id is null or p_party_id is null then
    raise exception 'Authenticated actor, request key, payment, and party are required' using errcode = '22023';
  end if;
  if p_kind not in ('customer', 'supplier') then
    raise exception 'Payment kind must be customer or supplier' using errcode = '22023';
  end if;

  select p.organization_id into v_org
  from public.profiles p
  where p.id = v_actor and p.is_active is distinct from false;
  if v_org is null or not public.payments_tool_allowed_for(v_org, p_kind, 'edit') then
    raise exception 'Payments edit permission is required' using errcode = '42501';
  end if;

  if p_amount is null or p_amount::text in ('NaN', 'Infinity', '-Infinity')
    or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Payment amount must be a positive amount with at most two decimals' using errcode = '22023';
  end if;
  if p_payment_date is null then
    raise exception 'Payment date is required' using errcode = '22023';
  end if;
  if p_payment_method not in ('cash', 'bank', 'card', 'other') then
    raise exception 'Invalid payment_method' using errcode = '22023';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception 'Payment allocations must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_allocations) > 500 then
    raise exception 'A payment may allocate at most 500 invoices' using errcode = '22023';
  end if;

  v_fingerprint := md5(jsonb_build_object(
    'kind', p_kind, 'payment_id', p_payment_id, 'party_id', p_party_id, 'amount', p_amount,
    'payment_date', p_payment_date, 'method', p_payment_method, 'notes', p_notes,
    'allocations', p_allocations, 'reference', p_reference,
    'payment_account_id', p_payment_account_id, 'account_currency', p_account_currency,
    'account_amount', p_account_amount, 'exchange_rate', p_exchange_rate
  )::text);
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_kind || ':' || p_request_key::text, 0));

  -- Lock the payment row: same-business check, already-voided check, and
  -- the old values (needed for the balance delta and the audit trail).
  if p_kind = 'customer' then
    select customer_id, amount, payment_method, payment_date, notes, reference, voided_at, edit_request_key, edit_request_fingerprint
      into v_old_party_id, v_old_amount, v_old_method, v_old_date, v_old_notes, v_old_reference, v_voided_at, v_existing_key, v_existing_fp
      from public.customer_payments
      where id = p_payment_id and organization_id = v_org
      for update;
    if not found then raise exception 'Payment is unavailable in this organization' using errcode = '22023'; end if;
  else
    select supplier_id, amount, payment_method, payment_date, notes, reference, voided_at, edit_request_key, edit_request_fingerprint
      into v_old_party_id, v_old_amount, v_old_method, v_old_date, v_old_notes, v_old_reference, v_voided_at, v_existing_key, v_existing_fp
      from public.supplier_payments
      where id = p_payment_id and organization_id = v_org
      for update;
    if not found then raise exception 'Payment is unavailable in this organization' using errcode = '22023'; end if;
  end if;
  if v_voided_at is not null then raise exception 'A voided payment cannot be edited' using errcode = '22023'; end if;

  -- Replay: the same edit key with the same content returns the payment.
  -- A stored key only blocks a retry of THAT edit; a new key is a new edit.
  if v_existing_key is not null and v_existing_key = p_request_key then
    if v_existing_fp is distinct from v_fingerprint then
      raise exception 'Request key was already used for a different edit' using errcode = '22023';
    end if;
    return public.payment_atomic_result(p_kind, p_payment_id, true);
  end if;

  -- Lock the party rows (old, and new when the party changes) in id
  -- order, so concurrent edits cannot deadlock. The stored balances are
  -- read after the lock.
  if p_kind = 'customer' then
    if p_party_id = v_old_party_id then
      select customer_name, coalesce(outstanding_balance, 0)
        into v_party_name, v_stored from public.customers
      where id = p_party_id and organization_id = v_org
        and is_active is distinct from false
      for update;
      if not found then raise exception 'Customer is unavailable in this organization' using errcode = '22023'; end if;
      v_old_party_name := v_party_name;
      v_old_party_stored := v_stored;
    else
      perform 1 from public.customers
      where id in (v_old_party_id, p_party_id) and organization_id = v_org
      order by id for update;
      select customer_name, coalesce(outstanding_balance, 0)
        into v_old_party_name, v_old_party_stored from public.customers
      where id = v_old_party_id and organization_id = v_org
        and is_active is distinct from false;
      if not found then raise exception 'Customer is unavailable in this organization' using errcode = '22023'; end if;
      select customer_name, coalesce(outstanding_balance, 0)
        into v_party_name, v_new_party_stored from public.customers
      where id = p_party_id and organization_id = v_org
        and is_active is distinct from false;
      if not found then raise exception 'Customer is unavailable in this organization' using errcode = '22023'; end if;
    end if;
  else
    if p_party_id = v_old_party_id then
      select supplier_name, coalesce(outstanding_balance, 0)
        into v_party_name, v_stored from public.suppliers
      where id = p_party_id and organization_id = v_org
        and is_active is distinct from false
      for update;
      if not found then raise exception 'Supplier is unavailable in this organization' using errcode = '22023'; end if;
      v_old_party_name := v_party_name;
      v_old_party_stored := v_stored;
    else
      perform 1 from public.suppliers
      where id in (v_old_party_id, p_party_id) and organization_id = v_org
      order by id for update;
      select supplier_name, coalesce(outstanding_balance, 0)
        into v_old_party_name, v_old_party_stored from public.suppliers
      where id = v_old_party_id and organization_id = v_org
        and is_active is distinct from false;
      if not found then raise exception 'Supplier is unavailable in this organization' using errcode = '22023'; end if;
      select supplier_name, coalesce(outstanding_balance, 0)
        into v_party_name, v_new_party_stored from public.suppliers
      where id = p_party_id and organization_id = v_org
        and is_active is distinct from false;
      if not found then raise exception 'Supplier is unavailable in this organization' using errcode = '22023'; end if;
    end if;
  end if;

  -- The create audit row records the stored balance BEFORE the payment.
  -- The exact restore of the old amount is current stored +
  -- least(old amount, previous): see the header comment.
  select (new_values->>'previous_outstanding_balance')::numeric into v_previous
  from public.audit_logs
  where organization_id = v_org and entity_type = case when p_kind = 'customer' then 'customer_payment' else 'supplier_payment' end
    and entity_id = p_payment_id and action in ('allocated', 'created')
  order by created_at desc limit 1;
  if v_previous is not null then
    v_restore := v_old_party_stored + least(v_old_amount, v_previous);
    v_restored_from := 'recorded';
  else
    v_restore := v_old_party_stored + v_old_amount;
    v_restored_from := 'added_back';
  end if;

  -- Validate every new allocation: shape, scale, duplicates, total, and
  -- that the invoice belongs to the (new) party in this organization.
  for v_alloc in select value from jsonb_array_elements(p_allocations) loop
    if jsonb_typeof(v_alloc) is distinct from 'object' then
      raise exception 'Invalid payment allocation' using errcode = '22023';
    end if;
    v_alloc_invoice := (v_alloc->>'invoice_id')::uuid;
    v_alloc_amount := (v_alloc->>'amount')::numeric;
    if v_alloc_invoice is null or v_alloc_amount is null
      or v_alloc_amount::text in ('NaN', 'Infinity', '-Infinity')
      or v_alloc_amount < 0 or v_alloc_amount <> round(v_alloc_amount, 2) then
      raise exception 'Invalid payment allocation: amounts must be non-negative with at most two decimals' using errcode = '22023';
    end if;
    if v_alloc_invoice = any(v_seen) then
      raise exception 'Duplicate allocation for the same invoice' using errcode = '22023';
    end if;
    v_seen := array_append(v_seen, v_alloc_invoice);
    v_alloc_total := v_alloc_total + v_alloc_amount;
    if p_kind = 'customer' then
      perform 1 from public.sales_transactions st
      where st.id = v_alloc_invoice and st.organization_id = v_org
        and st.customer_id = p_party_id and st.payment_type = 'credit'
        and st.status not in ('cancelled', 'void');
      if not found then raise exception 'Allocated invoice is unavailable for this payment' using errcode = '22023'; end if;
    else
      perform 1 from public.purchase_transactions pt
      where pt.id = v_alloc_invoice and pt.organization_id = v_org
        and pt.supplier_id = p_party_id;
      if not found then raise exception 'Allocated purchase is unavailable for this payment' using errcode = '22023'; end if;
    end if;
  end loop;
  if v_alloc_total > p_amount then
    raise exception 'Allocations exceed the payment amount' using errcode = '22023';
  end if;

  -- Remaining-balance validation, using the same derivation the UI uses,
  -- against the NEW party — and excluding this payment's own old
  -- allocations, which are replaced by the edit. The pool is computed
  -- BEFORE the new allocations are written, so the edit never funds
  -- itself. Voided payments are excluded from the pool and from the
  -- explicit allocations.
  if p_kind = 'customer' then
    select greatest(
      coalesce((select sum(cp.amount) from public.customer_payments cp
        where cp.organization_id = v_org and cp.customer_id = p_party_id and cp.voided_at is null and cp.id <> p_payment_id), 0)
      - coalesce((select sum(a.amount) from public.customer_payment_allocations a
        join public.sales_transactions st on st.id = a.sales_transaction_id
        where a.organization_id = v_org and st.organization_id = v_org and st.customer_id = p_party_id
          and a.customer_payment_id <> p_payment_id
          and not exists (select 1 from public.customer_payments cp2 where cp2.id = a.customer_payment_id and cp2.voided_at is not null)), 0),
      0
    ) into v_pool;

    for v_invoice in
      select st.id, st.total_amount, st.discount_amount, st.tax_amount,
        coalesce(st.sale_date, st.created_at::date) as sort_date, st.created_at
      from public.sales_transactions st
      where st.organization_id = v_org and st.customer_id = p_party_id
        and st.payment_type = 'credit' and st.status not in ('cancelled', 'void')
      order by coalesce(st.sale_date, st.created_at::date), st.created_at, st.id
    loop
      v_invoice_total := coalesce(v_invoice.total_amount, 0);
      if v_invoice_total <= 0 then
        select coalesce(sum(si.quantity * si.selling_price - si.discount), 0)
          into v_line_total from public.sales_items si
          where si.sales_transaction_id = v_invoice.id;
        v_invoice_total := greatest(0, v_line_total - coalesce(v_invoice.discount_amount, 0))
          + coalesce(v_invoice.tax_amount, 0);
      end if;
      select coalesce(sum(greatest(0, (
        select coalesce(sum(sri.quantity * sri.unit_price - sri.discount), 0)
        from public.sales_return_items sri where sri.sales_return_id = sr.id
      ))), 0) into v_returned
      from public.sales_returns sr
      where sr.sales_transaction_id = v_invoice.id and sr.organization_id = v_org
        and sr.status <> 'cancelled';
      select coalesce(sum(a.amount), 0) into v_explicit
      from public.customer_payment_allocations a
      where a.organization_id = v_org and a.sales_transaction_id = v_invoice.id
        and a.customer_payment_id <> p_payment_id
        and not exists (select 1 from public.customer_payments cp2 where cp2.id = a.customer_payment_id and cp2.voided_at is not null);
      v_remaining_after := greatest(0, v_invoice_total - v_returned - v_explicit);
      v_fallback := least(v_pool, v_remaining_after);
      v_remaining := v_remaining_after - v_fallback;
      v_pool := greatest(0, v_pool - v_fallback);
      select coalesce((select (value->>'amount')::numeric
        from jsonb_array_elements(p_allocations)
        where (value->>'invoice_id')::uuid = v_invoice.id), 0) into v_requested;
      if v_requested > v_remaining then
        raise exception 'Allocation exceeds the invoice remaining balance' using errcode = '22023';
      end if;
    end loop;
  else
    select greatest(
      coalesce((select sum(sp.amount) from public.supplier_payments sp
        where sp.organization_id = v_org and sp.supplier_id = p_party_id and sp.voided_at is null and sp.id <> p_payment_id), 0)
      - coalesce((select sum(a.amount) from public.supplier_payment_allocations a
        join public.purchase_transactions pt on pt.id = a.purchase_transaction_id
        where a.organization_id = v_org and pt.organization_id = v_org and pt.supplier_id = p_party_id
          and a.supplier_payment_id <> p_payment_id
          and not exists (select 1 from public.supplier_payments sp2 where sp2.id = a.supplier_payment_id and sp2.voided_at is not null)), 0),
      0
    ) into v_pool;

    for v_invoice in
      select pt.id, pt.purchase_date, pt.created_at
      from public.purchase_transactions pt
      where pt.organization_id = v_org and pt.supplier_id = p_party_id
      order by pt.created_at, pt.id
    loop
      select coalesce(sum(pi.quantity * pi.purchase_price), 0)
        into v_invoice_total from public.purchase_items pi
        where pi.purchase_transaction_id = v_invoice.id and pi.organization_id = v_org;
      select coalesce(sum(greatest(0, (
        select coalesce(sum(pri.quantity * pri.unit_price), 0)
        from public.purchase_return_items pri where pri.purchase_return_id = pr.id
      ))), 0) into v_returned
      from public.purchase_returns pr
      where pr.purchase_transaction_id = v_invoice.id and pr.organization_id = v_org
        and pr.status <> 'cancelled';
      select coalesce(sum(a.amount), 0) into v_explicit
      from public.supplier_payment_allocations a
      where a.organization_id = v_org and a.purchase_transaction_id = v_invoice.id
        and a.supplier_payment_id <> p_payment_id
        and not exists (select 1 from public.supplier_payments sp2 where sp2.id = a.supplier_payment_id and sp2.voided_at is not null);
      v_remaining_after := greatest(0, v_invoice_total - v_returned - v_explicit);
      v_fallback := least(v_pool, v_remaining_after);
      v_remaining := v_remaining_after - v_fallback;
      v_pool := greatest(0, v_pool - v_fallback);
      select coalesce((select (value->>'amount')::numeric
        from jsonb_array_elements(p_allocations)
        where (value->>'invoice_id')::uuid = v_invoice.id), 0) into v_requested;
      if v_requested > v_remaining then
        raise exception 'Allocation exceeds the purchase remaining balance' using errcode = '22023';
      end if;
    end loop;
  end if;

  -- Apply the edit: replace the allocations, update the payment row, and
  -- move the stored balance(s) by the exact restore + new amount.
  if p_kind = 'customer' then
    delete from public.customer_payment_allocations
    where customer_payment_id = p_payment_id and organization_id = v_org;
    update public.customer_payments
    set customer_id = p_party_id, amount = p_amount, payment_date = p_payment_date,
        payment_method = p_payment_method, notes = p_notes, reference = nullif(p_reference, ''),
        payment_account_id = p_payment_account_id, account_currency = p_account_currency,
        account_amount = p_account_amount, exchange_rate = p_exchange_rate,
        edited_at = now(), edit_request_key = p_request_key, edit_request_fingerprint = v_fingerprint
    where id = p_payment_id and organization_id = v_org;
    if p_party_id = v_old_party_id then
      v_new_stored := greatest(0, v_restore - p_amount);
      update public.customers
      set outstanding_balance = v_new_stored, updated_at = now()
      where id = p_party_id and organization_id = v_org;
    else
      update public.customers
      set outstanding_balance = v_restore, updated_at = now()
      where id = v_old_party_id and organization_id = v_org;
      v_new_stored := greatest(0, v_new_party_stored - p_amount);
      update public.customers
      set outstanding_balance = v_new_stored, updated_at = now()
      where id = p_party_id and organization_id = v_org;
    end if;
    insert into public.audit_logs (
      organization_id, actor_profile_id, action, entity_type, entity_id,
      entity_label, description, new_values
    ) values (
      v_org, v_actor, 'edited', 'customer_payment', p_payment_id, v_party_name,
      'Edited customer payment for ' || v_party_name,
      jsonb_build_object('customer_id', p_party_id, 'old_customer_id', v_old_party_id,
        'old_amount', v_old_amount, 'amount', p_amount,
        'old_payment_method', v_old_method, 'payment_method', p_payment_method,
        'old_payment_date', v_old_date, 'payment_date', p_payment_date,
        'old_notes', v_old_notes, 'notes', p_notes,
        'old_reference', v_old_reference, 'reference', p_reference,
        'allocations', p_allocations, 'request_key', p_request_key,
        'previous_outstanding_balance', v_old_party_stored, 'new_outstanding_balance', v_new_stored,
        'restored_from', v_restored_from)
    );
  else
    delete from public.supplier_payment_allocations
    where supplier_payment_id = p_payment_id and organization_id = v_org;
    update public.supplier_payments
    set supplier_id = p_party_id, amount = p_amount, payment_date = p_payment_date,
        payment_method = p_payment_method, notes = p_notes, reference = nullif(p_reference, ''),
        payment_account_id = p_payment_account_id, account_currency = p_account_currency,
        account_amount = p_account_amount, exchange_rate = p_exchange_rate,
        edited_at = now(), edit_request_key = p_request_key, edit_request_fingerprint = v_fingerprint
    where id = p_payment_id and organization_id = v_org;
    if p_party_id = v_old_party_id then
      v_new_stored := greatest(0, v_restore - p_amount);
      update public.suppliers
      set outstanding_balance = v_new_stored, updated_at = now()
      where id = p_party_id and organization_id = v_org;
    else
      update public.suppliers
      set outstanding_balance = v_restore, updated_at = now()
      where id = v_old_party_id and organization_id = v_org;
      v_new_stored := greatest(0, v_new_party_stored - p_amount);
      update public.suppliers
      set outstanding_balance = v_new_stored, updated_at = now()
      where id = p_party_id and organization_id = v_org;
    end if;
    insert into public.audit_logs (
      organization_id, actor_profile_id, action, entity_type, entity_id,
      entity_label, description, new_values
    ) values (
      v_org, v_actor, 'edited', 'supplier_payment', p_payment_id, v_party_name,
      'Edited supplier payment for ' || v_party_name,
      jsonb_build_object('supplier_id', p_party_id, 'old_supplier_id', v_old_party_id,
        'old_amount', v_old_amount, 'amount', p_amount,
        'old_payment_method', v_old_method, 'payment_method', p_payment_method,
        'old_payment_date', v_old_date, 'payment_date', p_payment_date,
        'old_notes', v_old_notes, 'notes', p_notes,
        'old_reference', v_old_reference, 'reference', p_reference,
        'allocations', p_allocations, 'request_key', p_request_key,
        'previous_outstanding_balance', v_old_party_stored, 'new_outstanding_balance', v_new_stored,
        'restored_from', v_restored_from)
    );
  end if;

  for v_alloc in select value from jsonb_array_elements(p_allocations) loop
    v_alloc_invoice := (v_alloc->>'invoice_id')::uuid;
    v_alloc_amount := (v_alloc->>'amount')::numeric;
    if v_alloc_amount > 0 then
      if p_kind = 'customer' then
        insert into public.customer_payment_allocations (
          organization_id, customer_payment_id, sales_transaction_id, amount
        ) values (v_org, p_payment_id, v_alloc_invoice, v_alloc_amount);
      else
        insert into public.supplier_payment_allocations (
          organization_id, supplier_payment_id, purchase_transaction_id, amount
        ) values (v_org, p_payment_id, v_alloc_invoice, v_alloc_amount);
      end if;
      v_allocated := v_allocated + v_alloc_amount;
    end if;
  end loop;

  return public.payment_atomic_result(p_kind, p_payment_id, false);
end;
$$;

revoke all on function public.edit_payment_atomic(uuid,text,uuid,uuid,numeric,date,text,text,jsonb,text,uuid,text,numeric,numeric) from public, anon;
grant execute on function public.edit_payment_atomic(uuid,text,uuid,uuid,numeric,date,text,text,jsonb,text,uuid,text,numeric,numeric) to authenticated;

drop function if exists public.create_payment_atomic(uuid, text, uuid, numeric, date, text, text, jsonb, text);
drop function if exists public.edit_payment_atomic(uuid, text, uuid, uuid, numeric, date, text, text, jsonb, text);
notify pgrst, 'reload schema';
