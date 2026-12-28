-- Requires Business Settings 06B/06C/06D and the account-aware settlement RPC.
begin;

create table public.payment_split_requests (
  organization_id uuid not null references public.organizations(id),
  request_key uuid not null,
  actor_id uuid not null,
  payload jsonb not null,
  parts jsonb not null,
  primary key (organization_id, request_key)
);
alter table public.payment_split_requests enable row level security;
revoke all on public.payment_split_requests from public, anon, authenticated, service_role;
create index payment_split_requests_parts_idx on public.payment_split_requests using gin (parts jsonb_path_ops);

-- History edits one settlement at a time. Keep a posted split's books total
-- and party intact until a whole-split correction workflow is available.
create function public.guard_split_part_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.edit_request_key is distinct from old.edit_request_key
    and (new.amount is distinct from old.amount
      or (to_jsonb(new)->>tg_argv[0]) is distinct from (to_jsonb(old)->>tg_argv[0]))
    and exists (
      select from public.payment_split_requests r
      where r.organization_id = old.organization_id and r.parts @> jsonb_build_array(
        jsonb_build_object('kind',tg_argv[1],'payment_id',old.id))
    ) then
    raise exception 'Keep the original amount and party when editing one part of a split payment' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_split_part_edit() from public, anon, authenticated, service_role;
create trigger customer_split_part_edit_guard before update of edit_request_key
  on public.customer_payments for each row execute function public.guard_split_part_edit('customer_id','customer');
create trigger supplier_split_part_edit_guard before update of edit_request_key
  on public.supplier_payments for each row execute function public.guard_split_part_edit('supplier_id','supplier');

create function public.create_payment_split_atomic(
  p_key uuid, p_kind text, p_party uuid, p_amount numeric, p_date date,
  p_method text, p_notes text, p_reference text, p_parts jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_request public.payment_split_requests%rowtype;
  v_payload jsonb;
  v_part jsonb;
  v_result jsonb := '[]';
  v_index integer := 0;
  v_total numeric := 0;
  v_amount numeric;
  v_currency text;
  v_books text;
  v_org_settings jsonb;
  v_id uuid;
  v_native numeric;
  v_rate numeric;
  v_account record;
begin
  select p.organization_id into v_org from public.profiles p
    where p.id = v_actor and p.is_active is distinct from false;
  if v_org is null or p_kind is null or p_kind not in ('customer','supplier')
    or not public.payments_tool_allowed_for(v_org,p_kind,'create') then
    raise exception 'Payments permission is required' using errcode = '42501';
  end if;
  if p_key is null or p_party is null or p_date is null or p_amount is null
    or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount <= 0
    or p_amount <> round(p_amount,2) or jsonb_typeof(p_parts) is distinct from 'array' then
    raise exception 'Enter a valid split payment total and date' using errcode = '22023';
  end if;
  if jsonb_array_length(p_parts) not between 2 and 50 then
    raise exception 'Add between two and fifty split payment lines' using errcode = '22023';
  end if;
  select to_jsonb(o) into v_org_settings from public.organizations o where o.id = v_org;
  select code into v_books from unnest(array[v_org_settings->>'books_currency',
    v_org_settings#>>'{regional_preferences,accountingCurrency}',v_org_settings->>'regional_preferences','PKR'])
    with ordinality as candidate(code,priority)
    where code in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD') order by priority limit 1;
  v_payload := jsonb_build_array(p_kind,p_party,p_amount,p_date,p_method,p_notes,p_reference,p_parts);
  perform pg_advisory_xact_lock(hashtextextended('payment-split:' || v_org::text || ':' || p_key::text, 0));
  select * into v_request from public.payment_split_requests
    where organization_id = v_org and request_key = p_key;
  if found then
    if v_request.actor_id is distinct from v_actor then
      raise exception 'This split belongs to another user' using errcode = '42501';
    end if;
    if v_request.payload is distinct from v_payload then
      raise exception 'This split has already been saved with different details. Review payment history' using errcode = '22023';
    end if;
    return jsonb_build_object('parts',v_request.parts,'replayed',true);
  end if;

  for v_part in select value from jsonb_array_elements(p_parts)
  loop
    v_index := v_index + 1;
    if jsonb_typeof(v_part) is distinct from 'object'
      or not (v_part ? 'payment_account_id') or jsonb_typeof(v_part->'allocations') is distinct from 'array'
      or coalesce(v_part->>'amount','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then
      raise exception 'Split line % has an invalid amount, account or allocation', v_index using errcode = '22023';
    end if;
    v_amount := (v_part->>'amount')::numeric;
    if v_amount <= 0 then
      raise exception 'Enter a positive amount on split line %', v_index using errcode = '22023';
    end if;
    if v_part->>'payment_account_id' is not null and v_part->>'payment_account_id'
      !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Choose a valid account on split line %', v_index using errcode = '22023';
    end if;
    if exists (select from jsonb_object_keys(v_part) as field(key)
      where key not in ('amount','payment_account_id','account_currency','account_amount','exchange_rate','allocations')) then
      raise exception 'Split line % contains unsupported payment fields', v_index using errcode = '22023';
    end if;
    v_id := (v_part->>'payment_account_id')::uuid;
    v_currency := v_part->>'account_currency';
    v_native := null;
    v_rate := null;
    if v_id is not null then
      select a.currency,a.is_enabled,a.archived_at into v_account
        from public.payment_accounts a where a.organization_id = v_org and a.id = v_id for share;
      if not found or not v_account.is_enabled or v_account.archived_at is not null
        or v_currency is distinct from v_account.currency then
        raise exception 'Choose an enabled account with matching currency on split line %', v_index using errcode = '22023';
      end if;
      if coalesce(v_part->>'account_amount','') !~ '^[0-9]{1,13}([.][0-9]{1,3})?$'
        or coalesce(v_part->>'exchange_rate','') !~ '^[0-9]{1,10}([.][0-9]{1,8})?$' then
        raise exception 'Enter the exact native amount and exchange rate on split line %', v_index using errcode = '22023';
      end if;
      v_native := (v_part->>'account_amount')::numeric;
      v_rate := (v_part->>'exchange_rate')::numeric;
      if v_native <= 0 or v_rate <= 0
         or v_native <> round(v_native,case v_currency when 'JPY' then 0 when 'KWD' then 3 else 2 end) then
        raise exception 'Enter the exact native amount and exchange rate on split line %', v_index using errcode = '22023';
      end if;
      if (v_currency = v_books and v_rate <> 1)
        or round(v_native * v_rate,case v_books when 'JPY' then 0 when 'KWD' then 3 else 2 end) <> v_amount then
        raise exception 'The native amount and exchange rate do not reconcile on split line %', v_index using errcode = '22023';
      end if;
    elsif v_currency is not null or v_part->>'account_amount' is not null or v_part->>'exchange_rate' is not null then
      raise exception 'Cash cannot carry foreign amount fields on split line %', v_index using errcode = '22023';
    end if;
    v_total := v_total + v_amount;
    v_result := v_result || jsonb_build_array(public.create_payment_atomic(
      gen_random_uuid(),p_kind,p_party,v_amount,p_date,p_method,p_notes,v_part->'allocations',
      p_reference,v_id,v_currency,v_native,v_rate
    ));
  end loop;
  if v_total <> p_amount then
    raise exception 'Split lines do not match the payment total' using errcode = '22023';
  end if;
  insert into public.payment_split_requests values (v_org,p_key,v_actor,v_payload,v_result);
  return jsonb_build_object('parts',v_result,'replayed',false);
end;
$$;
revoke all on function public.create_payment_split_atomic(uuid,text,uuid,numeric,date,text,text,text,jsonb) from public, anon, service_role;
grant execute on function public.create_payment_split_atomic(uuid,text,uuid,numeric,date,text,text,text,jsonb) to authenticated;

create function public.get_payment_split_status(p_key uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.payment_split_requests r
    join public.profiles p on p.organization_id = r.organization_id and p.id = r.actor_id
    where r.request_key = p_key and p.id = auth.uid() and p.is_active is distinct from false
  );
$$;
revoke all on function public.get_payment_split_status(uuid) from public, anon, service_role;
grant execute on function public.get_payment_split_status(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
