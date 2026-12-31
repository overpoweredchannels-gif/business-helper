-- 20261231 refund traceability + purchase landed cost (additive, idempotent)
-- QA first: apply on tradeos-test, smoke test, then production trade os.
-- Legacy sales_returns keep NULL refund fields = "refund not recorded".

alter table public.sales_returns
  add column if not exists refund_amount numeric(16,3),
  add column if not exists refund_method text,
  add column if not exists refund_payment_account_id uuid,
  add column if not exists refund_status text,
  add column if not exists refund_recorded_by_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists refund_recorded_at timestamptz,
  add column if not exists refund_date date;

do $$ begin
  alter table public.sales_returns add constraint sales_returns_refund_method_check
    check (refund_method is null or refund_method in ('cash','card','bank','credit_adjust'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sales_returns add constraint sales_returns_refund_status_check
    check (refund_status is null or refund_status in ('recorded','pending','not_applicable','reversed'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sales_returns add constraint sales_returns_refund_amount_check
    check (refund_amount is null or refund_amount >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.sales_returns add constraint sales_returns_refund_account_fk
    foreign key (organization_id, refund_payment_account_id)
    references public.payment_accounts(organization_id, id) on delete restrict;
exception when duplicate_object then null; end $$;

create index if not exists sales_returns_org_refund_idx
  on public.sales_returns (organization_id, refund_date, refund_method);

-- Landed cost: supplier total stays in purchase_transactions.total_amount;
-- transport/fuel expense total stays in expenses; allocation is audit here.
alter table public.purchase_items
  add column if not exists allocated_expense_amount numeric(16,3) not null default 0,
  add column if not exists landed_unit_cost numeric(16,4);

create table if not exists public.purchase_expense_allocations (
  id uuid not null default gen_random_uuid() primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  expense_id uuid not null references public.expenses(id) on delete cascade,
  purchase_item_id uuid not null references public.purchase_items(id) on delete cascade,
  allocated_amount numeric(16,3) not null check (allocated_amount >= 0),
  allocation_basis text not null default 'value' check (allocation_basis in ('value','quantity')),
  created_at timestamptz not null default now(),
  unique (expense_id, purchase_item_id)
);
alter table public.purchase_expense_allocations enable row level security;
create index if not exists purchase_expense_alloc_org_idx
  on public.purchase_expense_allocations (organization_id, expense_id);

-- Cancelling a return reverses its refund trace (amount/method kept).
create or replace function public.sales_return_refund_reversed()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'confirmed' and new.status = 'cancelled'
     and new.refund_status = 'recorded' then
    new.refund_status := 'reversed';
  end if;
  return new;
end $$;
drop trigger if exists sales_returns_refund_reversed on public.sales_returns;
create trigger sales_returns_refund_reversed
  before update of status on public.sales_returns
  for each row execute function public.sales_return_refund_reversed();

-- ── Batch FIFO consumption (Umair, 31 Dec 2026) ──────────────────────────
-- Allocation ledger only: existing stock triggers still own stock totals,
-- so nothing double-decrements. Sale insert allocates oldest purchase
-- batch first at landed cost; returns/cancellations restore same batch.
create table if not exists public.inventory_batch_allocations (
  id uuid not null default gen_random_uuid() primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null,
  purchase_item_id uuid references public.purchase_items(id) on delete set null,
  batch_number text,
  sales_item_id uuid,
  sales_transaction_id uuid,
  quantity numeric(16,3) not null check (quantity > 0),
  quantity_restored numeric(16,3) not null default 0 check (quantity_restored >= 0),
  unit_cost numeric(16,4),
  cost_unknown boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.inventory_batch_allocations enable row level security;
create index if not exists batch_alloc_org_product_idx
  on public.inventory_batch_allocations (organization_id, product_id, created_at);
create index if not exists batch_alloc_purchase_item_idx
  on public.inventory_batch_allocations (purchase_item_id);
create index if not exists batch_alloc_sales_tx_idx
  on public.inventory_batch_allocations (sales_transaction_id);

create or replace function public.allocate_sale_batch_fifo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_left numeric := coalesce(new.quantity,0); v_batch record; v_take numeric;
begin
  select organization_id into v_org from public.sales_transactions where id = new.sales_transaction_id;
  if v_org is null or v_left <= 0 then return new; end if;
  for v_batch in
    select pi.id, pi.batch_number,
      coalesce(pi.landed_unit_cost, pi.purchase_price) as unit_cost,
      pi.quantity - coalesce((select sum(a.quantity - a.quantity_restored)
        from public.inventory_batch_allocations a where a.purchase_item_id = pi.id),0) as remaining
    from public.purchase_items pi
    join public.purchase_transactions pt on pt.id = pi.purchase_transaction_id
    where pt.organization_id = v_org and pi.product_id = new.product_id
    order by pi.created_at asc, pi.id asc
  loop
    exit when v_left <= 0;
    v_take := least(v_batch.remaining, v_left);
    if v_take > 0 then
      insert into public.inventory_batch_allocations
        (organization_id, product_id, purchase_item_id, batch_number, sales_item_id,
         sales_transaction_id, quantity, unit_cost, cost_unknown)
      values (v_org, new.product_id, v_batch.id, v_batch.batch_number, new.id,
        new.sales_transaction_id, v_take, v_batch.unit_cost, v_batch.unit_cost is null);
      v_left := v_left - v_take;
    end if;
  end loop;
  if v_left > 0 then
    insert into public.inventory_batch_allocations
      (organization_id, product_id, sales_item_id, sales_transaction_id, quantity, cost_unknown)
    values (v_org, new.product_id, new.id, new.sales_transaction_id, v_left, true);
  end if;
  return new;
end $$;
drop trigger if exists sales_items_batch_fifo on public.sales_items;
create trigger sales_items_batch_fifo after insert on public.sales_items
  for each row execute function public.allocate_sale_batch_fifo();

create or replace function public.restore_sale_batch_on_return()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_tx uuid; v_left numeric := coalesce(new.quantity,0); v_alloc record; v_take numeric;
begin
  select sales_transaction_id into v_tx from public.sales_returns where id = new.sales_return_id;
  if v_tx is null or v_left <= 0 then return new; end if;
  for v_alloc in select * from public.inventory_batch_allocations
    where sales_transaction_id = v_tx and product_id = new.product_id
      and quantity > quantity_restored order by created_at asc
  loop
    exit when v_left <= 0;
    v_take := least(v_alloc.quantity - v_alloc.quantity_restored, v_left);
    update public.inventory_batch_allocations
      set quantity_restored = quantity_restored + v_take where id = v_alloc.id;
    v_left := v_left - v_take;
  end loop;
  return new;
end $$;
drop trigger if exists sales_return_items_batch_restore on public.sales_return_items;
create trigger sales_return_items_batch_restore after insert on public.sales_return_items
  for each row execute function public.restore_sale_batch_on_return();

create or replace function public.restore_sale_batch_on_cancel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(old.status,'') not in ('cancelled','void')
     and coalesce(new.status,'') in ('cancelled','void') then
    update public.inventory_batch_allocations
      set quantity_restored = quantity where sales_transaction_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists sales_transactions_batch_restore on public.sales_transactions;
create trigger sales_transactions_batch_restore after update of status on public.sales_transactions
  for each row execute function public.restore_sale_batch_on_cancel();

-- Batch status: received / sold(net) / remaining / value (null = unknown).
create or replace view public.batch_stock_status as
select pt.organization_id, pi.product_id, pi.id as purchase_item_id, pi.batch_number,
  pi.quantity as received_qty,
  coalesce(sum(a.quantity - a.quantity_restored),0) as sold_qty,
  pi.quantity - coalesce(sum(a.quantity - a.quantity_restored),0) as remaining_qty,
  coalesce(pi.landed_unit_cost, pi.purchase_price) as landed_unit_cost,
  (pi.landed_unit_cost is null and pi.purchase_price is null) as cost_unknown,
  case when coalesce(pi.landed_unit_cost, pi.purchase_price) is null then null
    else (pi.quantity - coalesce(sum(a.quantity - a.quantity_restored),0))
      * coalesce(pi.landed_unit_cost, pi.purchase_price) end as remaining_value,
  pi.created_at as received_at
from public.purchase_items pi
join public.purchase_transactions pt on pt.id = pi.purchase_transaction_id
left join public.inventory_batch_allocations a on a.purchase_item_id = pi.id
group by pt.organization_id, pi.product_id, pi.id, pi.batch_number, pi.quantity,
  pi.landed_unit_cost, pi.purchase_price, pi.created_at;


-- Employee-approval purchases: landed expense lines carried in input are
-- applied atomically with the purchase (31 Dec 2026).
create or replace function public.apply_purchase_expense_lines(
  p_org uuid, p_actor uuid, p_purchase uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_line jsonb; v_expense uuid; v_total numeric; v_value numeric; v_qty numeric;
begin
  if jsonb_typeof(p_input->'expense_lines') is distinct from 'array' then return; end if;
  select coalesce(sum(quantity*purchase_price),0), coalesce(sum(quantity),0)
    into v_value, v_qty from public.purchase_items where purchase_transaction_id=p_purchase;
  for v_line in select value from jsonb_array_elements(p_input->'expense_lines')
    where coalesce((value->>'amount')::numeric,0) > 0 loop
    if exists (select 1 from public.expenses where organization_id=p_org
      and purchase_transaction_id=p_purchase
      and lower(coalesce(expense_type,''))=lower(coalesce(nullif(v_line->>'expense_type',''),'Purchase Transport'))
      and amount=(v_line->>'amount')::numeric) then continue; end if;
    insert into public.expenses(organization_id, expense_type, amount, notes, expense_date,
      supplier_id, purchase_transaction_id, created_by_profile_id)
    values(p_org, coalesce(nullif(v_line->>'expense_type',''),'Purchase Transport'),
      (v_line->>'amount')::numeric, nullif(v_line->>'notes',''),
      coalesce(nullif(p_input->>'purchase_date','')::date, current_date),
      nullif(p_input->>'supplier_id','')::uuid, p_purchase, p_actor)
    returning id into v_expense;
    insert into public.purchase_expense_allocations
      (organization_id, expense_id, purchase_item_id, allocated_amount, allocation_basis)
    select p_org, v_expense, pi.id,
      round((v_line->>'amount')::numeric * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value
        else pi.quantity/nullif(v_qty,0) end, 3),
      case when v_value>0 then 'value' else 'quantity' end
    from public.purchase_items pi where pi.purchase_transaction_id=p_purchase
    on conflict (expense_id, purchase_item_id) do nothing;
  end loop;
  select coalesce(sum(amount),0) into v_total from public.expenses
    where organization_id=p_org and purchase_transaction_id=p_purchase;
  if v_total > 0 then
    update public.purchase_items pi set
      allocated_expense_amount = round(v_total * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value else pi.quantity/nullif(v_qty,0) end,3),
      landed_unit_cost = pi.purchase_price + round(v_total * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value else pi.quantity/nullif(v_qty,0) end,3)
        / nullif(pi.quantity,0)
    where pi.purchase_transaction_id=p_purchase;
  end if;
end $$;
revoke all on function public.apply_purchase_expense_lines(uuid,uuid,uuid,jsonb) from public,anon,authenticated;

-- write_employee_purchase redefined from 20261229 with expense_lines applied.
create or replace function public.write_employee_purchase(p_org uuid,p_actor uuid,p_input jsonb,p_snapshot jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_result jsonb;
  v_posting jsonb;
  v_parts jsonb;
  v_part jsonb;
  v_payment uuid;
  v_purchase uuid;
  v_supplier uuid;
begin
  if p_input?'payment_parts' and nullif(p_input->>'request_key','') is null then
    raise exception 'A request key is required for multiple payments' using errcode='22023';
  end if;
  v_result:=public.create_purchase_atomic(p_org,p_actor,p_input);
  if v_result->>'replayed'='true' then return v_result; end if;
  v_posting:=public.employee_named_posting(p_org,coalesce(p_snapshot,p_input)-'payment_parts',
    coalesce(p_input->>'payment_type','cash')='cash' and (v_result#>>'{transaction,total_amount}')::numeric>0,p_snapshot is not null);
  if p_input?'payment_parts' then
    if v_posting<>'{}' or coalesce(p_input->>'payment_type','cash')<>'cash' then
      raise exception 'Multiple payments require a paid purchase without a single account' using errcode='22023';
    end if;
    v_parts:=public.invoice_payment_parts(p_org,coalesce(p_snapshot,p_input)->'payment_parts',p_snapshot is not null);
    perform public.assert_invoice_payment_total(v_parts,(v_result#>>'{transaction,total_amount}')::numeric);
    v_purchase:=(v_result#>>'{transaction,id}')::uuid;
    v_supplier:=(p_input->>'supplier_id')::uuid;
    for v_part in select value from jsonb_array_elements(v_parts) loop
      insert into public.supplier_payments(organization_id,supplier_id,amount,payment_date,payment_method,notes,
        created_by_profile_id,payment_account_id,account_currency,account_amount,exchange_rate)
      values(p_org,v_supplier,(v_part->>'amount')::numeric,(v_result#>>'{transaction,purchase_date}')::date,
        case when v_part->>'payment_account_id' is null then 'cash' else 'bank' end,'Split purchase tender',p_actor,
        (v_part->>'payment_account_id')::uuid,v_part->>'account_currency',
        (v_part->>'account_amount')::numeric,(v_part->>'exchange_rate')::numeric) returning id into v_payment;
      insert into public.supplier_payment_allocations(organization_id,supplier_payment_id,purchase_transaction_id,amount)
      values(p_org,v_payment,v_purchase,(v_part->>'amount')::numeric);
    end loop;
    update public.purchase_transactions set split_tender=v_parts where organization_id=p_org and id=v_purchase;
    v_result:=jsonb_set(v_result,'{transaction,split_tender}',v_parts);
  elsif v_posting<>'{}'::jsonb then
    update public.purchase_transactions set payment_account_id=(v_posting->>'payment_account_id')::uuid,
      account_currency=v_posting->>'account_currency', account_amount=(v_posting->>'account_amount')::numeric,
      exchange_rate=(v_posting->>'exchange_rate')::numeric
      where organization_id=p_org and id=(v_result#>>'{transaction,id}')::uuid;
    if not found then raise exception 'Purchase posting record is missing'; end if;
    v_result:=jsonb_set(v_result,'{transaction}',(v_result->'transaction')||v_posting);
  end if;
  perform public.apply_purchase_expense_lines(p_org,p_actor,
    (v_result#>>'{transaction,id}')::uuid,p_input);
  return v_result;
end;
$$;
revoke all on function public.write_employee_purchase(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

-- Refund settlement split + damaged/sellable preparation (pending Umair
-- direction on damaged handling; columns only, default sellable).
alter table public.sales_returns
  add column if not exists return_value numeric(16,3),
  add column if not exists settlement_applied_amount numeric(16,3),
  add column if not exists settlement_excess_amount numeric(16,3);
alter table public.sales_return_items
  add column if not exists condition text not null default 'sellable'
    check (condition in ('sellable','damaged'));
create table if not exists public.refund_settlements (
  id uuid not null default gen_random_uuid() primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  sales_return_id uuid not null references public.sales_returns(id) on delete cascade,
  classification text not null default 'Sales Refund',
  method text, amount numeric(16,3) not null default 0,
  payment_account_id uuid, status text not null default 'recorded'
    check (status in ('recorded','pending','reversed')),
  request_key text, created_at timestamptz not null default now(),
  unique (organization_id, request_key)
);
alter table public.refund_settlements enable row level security;
-- Valuation cutover flag: batch FIFO is traceability only until Umair
-- supersedes 22 Oct valuation (stock x last purchase price). Dashboard/
-- BI/P&L valuation is NOT changed by this migration.

-- ── Refund payment-account posting (31 Dec 2026) ─────────────────────────
-- refund_settlements is the settlement record the account ledger reads:
-- cash/card/bank excess = Sales Refund outflow from the selected
-- account (null = built-in Cash); credit_adjust posts no cash.
-- Idempotent: one settlement per return and per (org, request_key), so
-- a sync retry can never double-post. Cancelling a return marks the
-- settlement reversed + recovery pending (money not yet back); the
-- ledger keeps the outflow until recovery_status='recovered', when a
-- reversing inflow nets it to zero.
alter table public.refund_settlements
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8),
  add column if not exists refund_date date,
  add column if not exists recovery_status text not null default 'not_applicable',
  add column if not exists reversed_at timestamptz;
do $$ begin
  alter table public.refund_settlements add constraint refund_settlements_recovery_check
    check (recovery_status in ('not_applicable','pending','recovered'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.refund_settlements add constraint refund_settlements_account_fk
    foreign key (organization_id, payment_account_id)
    references public.payment_accounts(organization_id, id) on delete restrict;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.refund_settlements add constraint refund_settlements_account_fields check (
    (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
    or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
        and account_amount > 0 and exchange_rate > 0));
exception when duplicate_object then null; end $$;
create unique index if not exists refund_settlements_return_uidx
  on public.refund_settlements (organization_id, sales_return_id);
create index if not exists refund_settlements_org_date_idx
  on public.refund_settlements (organization_id, refund_date);
drop trigger if exists refund_settlements_account_guard on public.refund_settlements;
create trigger refund_settlements_account_guard
  before insert or update of payment_account_id, account_currency on public.refund_settlements
  for each row execute function public.validate_payment_account_posting();
alter table public.sales_returns
  add column if not exists refund_recovery_status text;
create or replace function public.sales_return_refund_reversed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'confirmed' and new.status = 'cancelled'
     and new.refund_status = 'recorded' then
    new.refund_status := 'reversed';
    if coalesce(new.refund_amount,0) > 0
       and new.refund_method in ('cash','card','bank') then
      new.refund_recovery_status := 'pending';
    else
      new.refund_recovery_status := 'not_applicable';
    end if;
    update public.refund_settlements
      set status = 'reversed', reversed_at = now(),
          recovery_status = case when amount > 0 and method in ('cash','card','bank')
            then 'pending' else 'not_applicable' end
      where organization_id = new.organization_id
        and sales_return_id = new.id and status = 'recorded';
  end if;
  return new;
end $$;

-- ── Landed-cost payee accounting (31 Dec 2026) ───────────────────────────
-- Who the transport/fuel money belongs to decides the ledger:
--  supplier_billed     -> supplier payable (supplier_id set, no account)
--  transporter_paid    -> cash (null account) or selected account outflow;
--                         supplier ledger untouched (supplier_id null)
--  employee_paid       -> reimbursement payable to payee_profile_id
--  transporter_invoiced-> payable to named transporter, unpaid until settled
-- Capitalised landed cost is excluded from operating expenses/P&L
-- until it reaches COGS through batch consumption; purchase_price is
-- never overwritten (landed_unit_cost carries the allocation).
alter table public.expenses
  add column if not exists payee_type text,
  add column if not exists payee_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists payee_name text,
  add column if not exists reimbursement_status text,
  add column if not exists capitalised boolean not null default false;
do $$ begin
  alter table public.expenses add constraint expenses_payee_type_check
    check (payee_type is null or payee_type in
      ('supplier_billed','transporter_paid','employee_paid','transporter_invoiced'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_reimbursement_check
    check (reimbursement_status is null or reimbursement_status in ('pending','paid'));
exception when duplicate_object then null; end $$;
update public.expenses set capitalised = true
  where purchase_transaction_id is not null and capitalised = false;

-- Direct stock-in auto-batch: a manual stock increase without a
-- purchase/supplier record still gets a unique batch number
-- (Umair inventory purpose). Read-only display via the view below;
-- OPPRESSO Inventory surfaces are untouched.
create or replace function public.assign_direct_stock_batch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.movement_type = 'adjustment_in' and new.quantity_delta > 0
     and (new.batch_number is null or trim(new.batch_number) = '') then
    new.batch_number := 'ADJ-' || to_char(now(), 'YYYYMMDD') || '-'
      || substr(md5(new.id::text), 1, 8);
  end if;
  return new;
end $$;
drop trigger if exists inventory_transactions_direct_batch on public.inventory_transactions;
create trigger inventory_transactions_direct_batch
  before insert on public.inventory_transactions
  for each row execute function public.assign_direct_stock_batch();
create or replace view public.direct_stock_batches as
select organization_id, product_id, batch_number, quantity_delta as received_qty,
  expiry_date, reason, created_at as received_at
from public.inventory_transactions
where movement_type = 'adjustment_in' and quantity_delta > 0
  and batch_number is not null;

-- apply_purchase_expense_lines with payee accounting (replaces above).
create or replace function public.apply_purchase_expense_lines(
  p_org uuid, p_actor uuid, p_purchase uuid, p_input jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_line jsonb; v_expense uuid; v_total numeric; v_value numeric; v_qty numeric;
  v_payee text; v_account uuid; v_currency text;
begin
  if jsonb_typeof(p_input->'expense_lines') is distinct from 'array' then return; end if;
  select coalesce(sum(quantity*purchase_price),0), coalesce(sum(quantity),0)
    into v_value, v_qty from public.purchase_items where purchase_transaction_id=p_purchase;
  for v_line in select value from jsonb_array_elements(p_input->'expense_lines')
    where coalesce((value->>'amount')::numeric,0) > 0 loop
    if exists (select 1 from public.expenses where organization_id=p_org
      and purchase_transaction_id=p_purchase
      and lower(coalesce(expense_type,''))=lower(coalesce(nullif(v_line->>'expense_type',''),'Purchase Transport'))
      and amount=(v_line->>'amount')::numeric) then continue; end if;
    v_payee := case when v_line->>'payee_type' in
      ('supplier_billed','transporter_paid','employee_paid','transporter_invoiced')
      then v_line->>'payee_type' else 'transporter_paid' end;
    v_account := case when v_payee='transporter_paid'
      then nullif(v_line->>'payment_account_id','')::uuid else null end;
    select currency into v_currency from public.payment_accounts
      where id=v_account and organization_id=p_org;
    if v_currency is null then v_account := null; end if;
    insert into public.expenses(organization_id, expense_type, amount, notes, expense_date,
      supplier_id, purchase_transaction_id, created_by_profile_id,
      payee_type, payee_profile_id, payee_name, reimbursement_status, capitalised,
      payment_account_id, account_currency, account_amount, exchange_rate)
    values(p_org, coalesce(nullif(v_line->>'expense_type',''),'Purchase Transport'),
      (v_line->>'amount')::numeric, nullif(v_line->>'notes',''),
      coalesce(nullif(p_input->>'purchase_date','')::date, current_date),
      case when v_payee='supplier_billed' then nullif(p_input->>'supplier_id','')::uuid else null end,
      p_purchase, p_actor, v_payee,
      case when v_payee='employee_paid' then p_actor else null end,
      nullif(v_line->>'payee_name',''),
      case when v_payee='employee_paid' then 'pending' else null end, true,
      v_account, v_currency,
      case when v_account is null then null else (v_line->>'amount')::numeric end,
      case when v_account is null then null else 1 end)
    returning id into v_expense;
    insert into public.purchase_expense_allocations
      (organization_id, expense_id, purchase_item_id, allocated_amount, allocation_basis)
    select p_org, v_expense, pi.id,
      round((v_line->>'amount')::numeric * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value
        else pi.quantity/nullif(v_qty,0) end, 3),
      case when v_value>0 then 'value' else 'quantity' end
    from public.purchase_items pi where pi.purchase_transaction_id=p_purchase
    on conflict (expense_id, purchase_item_id) do nothing;
  end loop;
  select coalesce(sum(amount),0) into v_total from public.expenses
    where organization_id=p_org and purchase_transaction_id=p_purchase;
  if v_total > 0 then
    update public.purchase_items pi set
      allocated_expense_amount = round(v_total * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value else pi.quantity/nullif(v_qty,0) end,3),
      landed_unit_cost = pi.purchase_price + round(v_total * case when v_value>0
        then pi.quantity*pi.purchase_price/v_value else pi.quantity/nullif(v_qty,0) end,3)
        / nullif(pi.quantity,0)
    where pi.purchase_transaction_id=p_purchase;
  end if;
end $$;
revoke all on function public.apply_purchase_expense_lines(uuid,uuid,uuid,jsonb) from public,anon,authenticated;

-- ── Final choices delta (Umair approved 31 Dec 2026) ──
-- Additive/idempotent and separately runnable: QA already has everything
-- above, so this section alone may be applied on QA and production.
-- Damaged returns never become sellable stock; late transport splits
-- between remaining stock and already-sold COGS; oversell cost stays
-- queued until resolved; direct batches join FIFO at unknown cost.

alter table public.sales_return_items
  add column if not exists condition text not null default 'sellable';
alter table public.sales_returns
  add column if not exists refund_recovery_status text;
alter table public.expenses
  add column if not exists payee_type text,
  add column if not exists reimbursement_status text,
  add column if not exists capitalised boolean not null default false,
  add column if not exists settled_at timestamptz;

-- 1) Damaged returns: copied from 20260928_pos_sequence_return_stock_guards
-- with damaged lines signed_quantity = 0, so they never add sellable
-- stock (and cancelling/deleting them never removes any). Sellable
-- lines are unchanged. apply_sales_return_inventory_changes already
-- ignores zero deltas (no stock change, no inventory movement).
create or replace function public.inventory_sync_sale_return_item()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_changes jsonb;
begin
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'organization_id', coalesce(i.organization_id, sr.organization_id),
    'product_id', i.product_id, 'reference_id', i.sales_return_id,
    'signed_quantity', case when i.condition = 'damaged' then 0 else i.quantity end,
    'unit_mode', coalesce(i.unit_mode, 'main'),
    'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', i.created_at
  )), '[]'::jsonb)
  into v_changes
  from new_rows i
  left join public.sales_returns sr on sr.id = i.sales_return_id;
  perform public.apply_sales_return_inventory_changes(v_changes);
  return null;
end $$;

create or replace function public.inventory_sync_sale_return_item_update()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_changes jsonb;
begin
  perform sr.id from public.sales_returns sr
  where sr.id in (select i.sales_return_id from old_rows i
                  union select i.sales_return_id from new_rows i)
  order by sr.id for no key update;
  if exists (select 1 from new_rows i
    join public.sales_returns sr on sr.id = i.sales_return_id
    where sr.status = 'cancelled') then
    raise exception 'Items cannot be edited on a cancelled sales return' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(c.change), '[]'::jsonb) into v_changes
  from (
    select pg_catalog.jsonb_build_object(
      'organization_id', coalesce(i.organization_id, sr.organization_id),
      'product_id', i.product_id, 'reference_id', i.sales_return_id,
      'signed_quantity', case when i.condition = 'damaged' then 0 else -i.quantity end,
      'unit_mode', coalesce(i.unit_mode, 'main'),
      'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', i.created_at
    ) as change
    from old_rows i left join public.sales_returns sr on sr.id = i.sales_return_id
    union all
    select pg_catalog.jsonb_build_object(
      'organization_id', coalesce(i.organization_id, sr.organization_id),
      'product_id', i.product_id, 'reference_id', i.sales_return_id,
      'signed_quantity', case when i.condition = 'damaged' then 0 else i.quantity end,
      'unit_mode', coalesce(i.unit_mode, 'main'),
      'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', i.created_at
    )
    from new_rows i left join public.sales_returns sr on sr.id = i.sales_return_id
  ) c;
  perform public.apply_sales_return_inventory_changes(v_changes);
  return null;
end $$;

create or replace function public.inventory_sync_sale_return_item_delete()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_changes jsonb;
begin
  perform sr.id from public.sales_returns sr
  where sr.id in (select i.sales_return_id from old_rows i)
  order by sr.id for no key update;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'organization_id', coalesce(i.organization_id, sr.organization_id),
    'product_id', i.product_id, 'reference_id', i.sales_return_id,
    'signed_quantity', case when i.condition = 'damaged' then 0 else -i.quantity end,
    'unit_mode', coalesce(i.unit_mode, 'main'),
    'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', i.created_at
  )), '[]'::jsonb)
  into v_changes
  from old_rows i
  join public.sales_returns sr on sr.id = i.sales_return_id
  where sr.status is distinct from 'cancelled';
  perform public.apply_sales_return_inventory_changes(v_changes);
  return null;
end $$;

create or replace function public.cancel_sales_return_inventory()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_changes jsonb;
begin
  if exists (select 1 from old_rows o join new_rows n on n.id = o.id
    where o.status = 'cancelled' and n.status is distinct from 'cancelled') then
    raise exception 'Cancelled sales returns cannot be reactivated' using errcode = '22023';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'organization_id', coalesce(i.organization_id, sr.organization_id),
    'product_id', i.product_id, 'reference_id', i.sales_return_id,
    'signed_quantity', case when i.condition = 'damaged' then 0 else -i.quantity end,
    'unit_mode', coalesce(i.unit_mode, 'main'),
    'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', pg_catalog.now()
  )), '[]'::jsonb)
  into v_changes
  from old_rows o
  join new_rows n on n.id = o.id
  join public.sales_return_items i on i.sales_return_id = n.id
  join public.sales_returns sr on sr.id = i.sales_return_id
  where o.status is distinct from 'cancelled' and n.status = 'cancelled';
  perform public.apply_sales_return_inventory_changes(v_changes);
  return null;
end $$;

-- Damaged lines also never restore the sold batch allocation: that
-- quantity stays consumed, tracked only in damaged_return_stock below.
create or replace function public.restore_sale_batch_on_return()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_tx uuid; v_left numeric := coalesce(new.quantity,0); v_alloc record; v_take numeric;
begin
  if new.condition = 'damaged' then return new; end if;
  select sales_transaction_id into v_tx from public.sales_returns where id = new.sales_return_id;
  if v_tx is null or v_left <= 0 then return new; end if;
  for v_alloc in select * from public.inventory_batch_allocations
    where sales_transaction_id = v_tx and product_id = new.product_id
      and quantity > quantity_restored order by created_at asc
  loop
    exit when v_left <= 0;
    v_take := least(v_alloc.quantity - v_alloc.quantity_restored, v_left);
    update public.inventory_batch_allocations
      set quantity_restored = quantity_restored + v_take where id = v_alloc.id;
    v_left := v_left - v_take;
  end loop;
  return new;
end $$;

revoke all on function public.inventory_sync_sale_return_item() from public, anon, authenticated, service_role;
revoke all on function public.inventory_sync_sale_return_item_update() from public, anon, authenticated, service_role;
revoke all on function public.inventory_sync_sale_return_item_delete() from public, anon, authenticated, service_role;
revoke all on function public.cancel_sales_return_inventory() from public, anon, authenticated, service_role;
revoke all on function public.restore_sale_batch_on_return() from public, anon, authenticated, service_role;

drop trigger if exists inventory_sync_sale_return_item on public.sales_return_items;
create trigger inventory_sync_sale_return_item
  after insert on public.sales_return_items
  referencing new table as new_rows
  for each statement execute function public.inventory_sync_sale_return_item();
drop trigger if exists inventory_sync_sale_return_item_update on public.sales_return_items;
create trigger inventory_sync_sale_return_item_update
  after update on public.sales_return_items
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.inventory_sync_sale_return_item_update();
drop trigger if exists inventory_sync_sale_return_item_delete on public.sales_return_items;
create trigger inventory_sync_sale_return_item_delete
  after delete on public.sales_return_items
  referencing old table as old_rows
  for each statement execute function public.inventory_sync_sale_return_item_delete();
drop trigger if exists sales_return_cancel_reverses_items on public.sales_returns;
create trigger sales_return_cancel_reverses_items
  after update on public.sales_returns
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.cancel_sales_return_inventory();
drop trigger if exists sales_return_items_batch_restore on public.sales_return_items;
create trigger sales_return_items_batch_restore after insert on public.sales_return_items
  for each row execute function public.restore_sale_batch_on_return();

-- Damaged stock on hand per confirmed return (never sellable).
create or replace view public.damaged_return_stock as
select sr.organization_id, i.product_id, i.batch_number,
  sum(i.quantity) as qty,
  sr.id as sales_return_id, sr.return_number, sr.return_date
from public.sales_return_items i
join public.sales_returns sr on sr.id = i.sales_return_id
where i.condition = 'damaged' and sr.status = 'confirmed'
group by sr.organization_id, i.product_id, i.batch_number,
  sr.id, sr.return_number, sr.return_date;

-- 2) Late transport adjustment: transport arriving after part of the
-- purchase already sold. The remaining-stock part adjusts inventory
-- value through landed cost; the already-sold part is a COGS/profit
-- adjustment. No sale is blocked and historical invoices are untouched.
create table if not exists public.purchase_cost_adjustments (
  id uuid not null default gen_random_uuid() primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  expense_id uuid not null unique references public.expenses(id) on delete cascade,
  purchase_transaction_id uuid not null references public.purchase_transactions(id) on delete cascade,
  total_amount numeric(16,3) not null check (total_amount >= 0),
  remaining_stock_amount numeric(16,3) not null check (remaining_stock_amount >= 0),
  sold_cogs_amount numeric(16,3) not null check (sold_cogs_amount >= 0),
  created_at timestamptz not null default now()
);
alter table public.purchase_cost_adjustments enable row level security;
create index if not exists purchase_cost_adj_org_purchase_idx
  on public.purchase_cost_adjustments (organization_id, purchase_transaction_id);

create or replace function public.record_purchase_cost_adjustment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_total_qty numeric; v_sold_qty numeric; v_fraction numeric; v_sold_amount numeric;
begin
  if new.capitalised is not true or new.purchase_transaction_id is null
     or coalesce(new.amount,0) <= 0 then return new; end if;
  select coalesce(sum(pi.quantity),0),
    coalesce(sum((select coalesce(sum(a.quantity - a.quantity_restored),0)
      from public.inventory_batch_allocations a where a.purchase_item_id = pi.id)),0)
    into v_total_qty, v_sold_qty
  from public.purchase_items pi
  where pi.purchase_transaction_id = new.purchase_transaction_id;
  v_fraction := case when v_total_qty > 0
    then least(1, greatest(0, v_sold_qty / v_total_qty)) else 0 end;
  v_sold_amount := round(new.amount * v_fraction, 3);
  insert into public.purchase_cost_adjustments
    (organization_id, expense_id, purchase_transaction_id, total_amount,
     remaining_stock_amount, sold_cogs_amount)
  values (new.organization_id, new.id, new.purchase_transaction_id, new.amount,
    new.amount - v_sold_amount, v_sold_amount)
  on conflict (expense_id) do nothing;
  return new;
end $$;
revoke all on function public.record_purchase_cost_adjustment() from public, anon, authenticated, service_role;
drop trigger if exists expenses_purchase_cost_adjustment on public.expenses;
create trigger expenses_purchase_cost_adjustment
  after insert on public.expenses
  for each row execute function public.record_purchase_cost_adjustment();

-- 3) Oversell unresolved-cost queue: sold quantity whose batch cost is
-- still unknown (oversell remainder or direct batch), net of restores.
create or replace view public.unresolved_cost_sales as
select organization_id, product_id, sales_transaction_id,
  sum(quantity - quantity_restored) as qty, min(created_at) as created_at
from public.inventory_batch_allocations
where cost_unknown and quantity > quantity_restored
group by organization_id, product_id, sales_transaction_id;

-- 4) Direct-batch FIFO: manual adjustment_in batches (direct_stock_batches)
-- are consumed interleaved by received_at with purchase batches. Direct
-- cost is unknown (null, flagged) — never invented; allocation keeps
-- purchase_item_id null with batch_number set. Purchase-batch behaviour
-- and the oversell unknown remainder are otherwise unchanged.
create or replace function public.allocate_sale_batch_fifo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_left numeric := coalesce(new.quantity,0); v_batch record; v_take numeric;
begin
  select organization_id into v_org from public.sales_transactions where id = new.sales_transaction_id;
  if v_org is null or v_left <= 0 then return new; end if;
  for v_batch in
    select b.purchase_item_id, b.batch_number, b.unit_cost, b.remaining
    from (
      select pi.id as purchase_item_id, pi.batch_number,
        coalesce(pi.landed_unit_cost, pi.purchase_price) as unit_cost,
        pi.quantity - coalesce((select sum(a.quantity - a.quantity_restored)
          from public.inventory_batch_allocations a where a.purchase_item_id = pi.id),0) as remaining,
        pi.created_at as received_at, 0 as src_rank, pi.id::text as sort_key
      from public.purchase_items pi
      join public.purchase_transactions pt on pt.id = pi.purchase_transaction_id
      where pt.organization_id = v_org and pi.product_id = new.product_id
      union all
      select null::uuid, dsb.batch_number, null::numeric,
        sum(dsb.received_qty) - coalesce((select sum(a.quantity - a.quantity_restored)
          from public.inventory_batch_allocations a
          where a.organization_id = dsb.organization_id and a.product_id = dsb.product_id
            and a.purchase_item_id is null and a.batch_number = dsb.batch_number),0),
        min(dsb.received_at), 1, dsb.batch_number
      from public.direct_stock_batches dsb
      where dsb.organization_id = v_org and dsb.product_id = new.product_id
      group by dsb.organization_id, dsb.product_id, dsb.batch_number
    ) b
    order by b.received_at asc, b.src_rank asc, b.sort_key asc
  loop
    exit when v_left <= 0;
    v_take := least(greatest(v_batch.remaining,0), v_left);
    if v_take > 0 then
      insert into public.inventory_batch_allocations
        (organization_id, product_id, purchase_item_id, batch_number, sales_item_id,
         sales_transaction_id, quantity, unit_cost, cost_unknown)
      values (v_org, new.product_id, v_batch.purchase_item_id, v_batch.batch_number, new.id,
        new.sales_transaction_id, v_take, v_batch.unit_cost, v_batch.unit_cost is null);
      v_left := v_left - v_take;
    end if;
  end loop;
  if v_left > 0 then
    insert into public.inventory_batch_allocations
      (organization_id, product_id, sales_item_id, sales_transaction_id, quantity, cost_unknown)
    values (v_org, new.product_id, new.id, new.sales_transaction_id, v_left, true);
  end if;
  return new;
end $$;
revoke all on function public.allocate_sale_batch_fifo() from public, anon, authenticated, service_role;
drop trigger if exists sales_items_batch_fifo on public.sales_items;
create trigger sales_items_batch_fifo after insert on public.sales_items
  for each row execute function public.allocate_sale_batch_fifo();

-- 5) Settle/recovery RPCs. Owner-only when called with a user session
-- (auth.uid() present); a null uid means the trusted service-role/server
-- path, since public/anon are revoked. Idempotent: re-settling an
-- already-settled record changes nothing and returns true.
create or replace function public.mark_refund_recovered(p_org uuid, p_sales_return uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or p_sales_return is null then
    raise exception 'Organization and sales return are required' using errcode = '22023';
  end if;
  if auth.uid() is not null and not exists (
    select 1 from public.profiles p where p.id = auth.uid()
      and p.organization_id = p_org and p.role = 'owner'
      and p.is_active is distinct from false) then
    raise exception 'Owner access is required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sales_returns
    where id = p_sales_return and organization_id = p_org) then
    raise exception 'Sales return not found in this organization' using errcode = '22023';
  end if;
  update public.refund_settlements set recovery_status = 'recovered'
    where organization_id = p_org and sales_return_id = p_sales_return
      and recovery_status = 'pending';
  update public.sales_returns set refund_recovery_status = 'recovered'
    where organization_id = p_org and id = p_sales_return
      and refund_recovery_status = 'pending';
  return exists (select 1 from public.sales_returns
    where id = p_sales_return and organization_id = p_org
      and refund_recovery_status = 'recovered')
    or exists (select 1 from public.refund_settlements
      where organization_id = p_org and sales_return_id = p_sales_return
        and recovery_status = 'recovered');
end $$;
revoke all on function public.mark_refund_recovered(uuid,uuid) from public, anon;
grant execute on function public.mark_refund_recovered(uuid,uuid) to authenticated, service_role;

-- p_account null = built-in Cash (account fields stay null). Account
-- amount/rate follow apply_purchase_expense_lines: books amount, rate 1;
-- the expenses account guard trigger validates org/currency/enabled.
create or replace function public.settle_purchase_expense(p_org uuid, p_expense uuid, p_account uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_expense record; v_currency text;
begin
  if p_org is null or p_expense is null then
    raise exception 'Organization and expense are required' using errcode = '22023';
  end if;
  if auth.uid() is not null and not exists (
    select 1 from public.profiles p where p.id = auth.uid()
      and p.organization_id = p_org and p.role = 'owner'
      and p.is_active is distinct from false) then
    raise exception 'Owner access is required' using errcode = '42501';
  end if;
  select * into v_expense from public.expenses
    where id = p_expense and organization_id = p_org for update;
  if not found then
    raise exception 'Expense not found in this organization' using errcode = '22023';
  end if;
  if v_expense.payee_type not in ('employee_paid','transporter_invoiced') then
    raise exception 'Only employee-paid or transporter-invoiced expenses settle here'
      using errcode = '22023';
  end if;
  if v_expense.settled_at is not null
     or (v_expense.payee_type = 'employee_paid'
         and v_expense.reimbursement_status = 'paid') then
    return true;
  end if;
  if p_account is not null then
    select currency into v_currency from public.payment_accounts
      where id = p_account and organization_id = p_org;
    if v_currency is null then
      raise exception 'Payment account does not belong to this organization'
        using errcode = '23503';
    end if;
  end if;
  update public.expenses set
    reimbursement_status = case when payee_type = 'employee_paid'
      then 'paid' else reimbursement_status end,
    payment_account_id = p_account,
    account_currency = v_currency,
    account_amount = case when p_account is null then null else amount end,
    exchange_rate = case when p_account is null then null else 1 end,
    settled_at = now()
  where id = p_expense and organization_id = p_org;
  return true;
end $$;
revoke all on function public.settle_purchase_expense(uuid,uuid,uuid) from public, anon;
grant execute on function public.settle_purchase_expense(uuid,uuid,uuid) to authenticated, service_role;

-- Employee return RPC carries damaged/sellable condition (31 Dec 2026).
create or replace function public.post_employee_sales_return(p_request uuid, p_customer uuid, p_invoice uuid,
  p_date date, p_reason text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_owner boolean;
  v_invoice public.sales_transactions%rowtype;
  v_return public.sales_returns%rowtype;
  v_fingerprint text;
  v_number text;
begin
  select p.organization_id,p.role='owner' into v_org,v_owner from public.profiles p
  where p.id=v_actor and p.is_active is distinct from false;
  if v_org is null or not public.employee_direct_action_cutover(v_org)
    or not public.employee_sales_customer_allowed(v_org,'sales.return',p_customer) then
    raise exception 'Sales return access required' using errcode='42501';
  end if;
  if p_customer is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Customer and return items are required' using errcode='22023';
  end if;
  if length(btrim(p_reason))>500 then
    raise exception 'Return reason is too long' using errcode='22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'A return must contain between 1 and 500 items' using errcode='22023';
  end if;
  v_fingerprint := md5(jsonb_build_array(p_customer,p_invoice,p_date,nullif(btrim(p_reason),''),p_lines)::text);
  if p_request is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_request::text,0));
    select * into v_return from public.sales_returns where organization_id=v_org and request_key=p_request;
    if found then
      if v_return.created_by_profile_id is distinct from v_actor then raise exception 'Request id belongs to another actor' using errcode='42501'; end if;
      if v_return.request_fingerprint is distinct from v_fingerprint then
        raise exception 'Request id was already used for different return contents' using errcode='22023';
      end if;
      return jsonb_build_object('ok',true,'returnId',v_return.id,'returnNumber',v_return.return_number,'replayed',true);
    end if;
  end if;

  perform 1 from public.customers c where c.id=p_customer and c.organization_id=v_org and c.is_active is distinct from false;
  if not found then raise exception 'Customer is unavailable' using errcode='22023'; end if;
  if p_invoice is not null then
    select * into v_invoice from public.sales_transactions s where s.id=p_invoice and s.organization_id=v_org and s.customer_id=p_customer
      and s.status in ('paid','confirmed','partially_paid') for update;
    if not found or (not v_owner and v_invoice.created_by_profile_id is distinct from v_actor
      and not public.employee_sales_customer_allowed(v_org,'sales.view_all',p_customer)) then
      raise exception 'Invoice is unavailable for this return' using errcode='42501';
    end if;
  elsif not v_owner then
    raise exception 'Select a confirmed invoice for this return' using errcode='22023';
  end if;

  if exists (select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_price numeric,discount numeric,unit_mode text,batch_number text)
    left join public.products p on p.id=l.product_id and p.organization_id=v_org
    where p.id is null or l.quantity is null or l.quantity <= 0 or l.quantity::text in ('NaN','Infinity','-Infinity')
      or l.quantity <> round(l.quantity,3) or coalesce(l.unit_mode,'main') not in ('main','subunit')
      or (l.unit_mode='subunit' and coalesce(p.units_per_pack,0)<=0)
      or (l.unit_price is not null and (l.unit_price<0 or l.unit_price::text in ('NaN','Infinity','-Infinity')))
      or (l.discount is not null and (l.discount<0 or l.discount>l.unit_price or l.discount::text in ('NaN','Infinity','-Infinity')))
      or length(btrim(l.batch_number))>100) then
    raise exception 'A return item is invalid' using errcode='22023';
  end if;

  if p_invoice is not null and exists (
    with requested as (
      select l.product_id,sum(l.quantity * case when l.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_mode text)
      join public.products p on p.id=l.product_id group by l.product_id
    ), sold as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.sales_items i join public.products p on p.id=i.product_id where i.sales_transaction_id=p_invoice group by i.product_id
    ), returned as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.sales_return_items i join public.sales_returns r on r.id=i.sales_return_id
      join public.products p on p.id=i.product_id where r.sales_transaction_id=p_invoice and r.organization_id=v_org
        and r.status='confirmed' group by i.product_id
    )
    select 1 from requested q left join sold s using(product_id) left join returned r using(product_id)
    where q.qty > coalesce(s.qty,0)-coalesce(r.qty,0)
  ) then raise exception 'Return quantity exceeds the remaining invoice quantity' using errcode='22023'; end if;

  v_number := public.next_invoice_number(v_org,'sales_return')::text;
  v_number := 'SRN-' || lpad(v_number,greatest(6,length(v_number)),'0');
  insert into public.sales_returns(organization_id,return_number,customer_id,sales_transaction_id,return_date,reason,status,
    created_by_profile_id,request_key,request_fingerprint)
  values(v_org,v_number,p_customer,p_invoice,p_date,nullif(btrim(p_reason),''),'confirmed',v_actor,p_request,v_fingerprint)
  returning * into v_return;
  insert into public.sales_return_items(sales_return_id,organization_id,product_id,quantity,unit_price,discount,unit_mode,batch_number,expiry_date,condition)
  select v_return.id,v_org,l.product_id,l.quantity,l.unit_price,coalesce(l.discount,0),coalesce(l.unit_mode,'main'),l.batch_number,l.expiry_date,case when l.condition='damaged' then 'damaged' else 'sellable' end
  from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_price numeric,discount numeric,unit_mode text,batch_number text,expiry_date date,condition text);
  return jsonb_build_object('ok',true,'returnId',v_return.id,'returnNumber',v_return.return_number);
end;
$$;
revoke all on function public.post_employee_sales_return(uuid,uuid,uuid,date,text,jsonb) from public, anon;
grant execute on function public.post_employee_sales_return(uuid,uuid,uuid,date,text,jsonb) to authenticated;
