-- Requires the employee action registry, assignment, and access wizard migrations.
-- This migration installs the pilot infrastructure. It leaves all organizations
-- on their existing database policies until a separate, approved activation.
begin;

create table public.employee_action_cutover_orgs (
  organization_id uuid primary key references public.organizations(id) on delete cascade
);
alter table public.employee_action_cutover_orgs enable row level security;
revoke all on public.employee_action_cutover_orgs from public, anon, authenticated, service_role;

-- The desktop standalone server can read only the current caller's grant
-- using their verified token. It never needs a service key for this check.
create function public.current_employee_action_grant(p_org uuid, p_action text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'employee', jsonb_build_object('id', e.id, 'status', e.status, 'is_active', e.is_active),
    'grant', case when g.action_id is not null then jsonb_build_object('settings',g.settings) else null end
  )
  from public.employees e
  join public.profiles p on p.id = e.profile_id and p.organization_id = e.organization_id
  left join public.employee_action_grants g
    on g.organization_id = e.organization_id and g.employee_id = e.id and g.action_id = p_action
  where p.id = auth.uid() and e.organization_id = p_org and p.is_active is distinct from false
    and e.status = 'active' and e.is_active is distinct from false
    and 1 = (select count(*) from public.employees m where m.organization_id = p_org and m.profile_id = p.id)
$$;
revoke all on function public.current_employee_action_grant(uuid,text) from public, anon;
grant execute on function public.current_employee_action_grant(uuid,text) to authenticated;

create function public.employee_direct_action_allowed(p_org uuid, p_action text, p_posts_now boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = p_org
      and p.role = 'owner' and p.is_active is distinct from false
  ) or exists (
    select 1 from public.employees e join public.profiles p
      on p.id = e.profile_id and p.organization_id = e.organization_id
    join public.employee_action_grants g on g.organization_id = p_org and g.employee_id = e.id
    where p.id = auth.uid() and p.is_active is distinct from false and e.organization_id = p_org
      and e.status = 'active' and e.is_active is distinct from false and g.action_id = p_action
      and 1 = (select count(*) from public.employees m where m.organization_id = p_org and m.profile_id = p.id)
      and (not p_posts_now or g.settings->'auto_approve' = 'true'::jsonb)
  )
$$;
revoke all on function public.employee_direct_action_allowed(uuid,text,boolean) from public, anon;
grant execute on function public.employee_direct_action_allowed(uuid,text,boolean) to authenticated;

create function public.employee_direct_action_cutover(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employee_action_cutover_orgs c join public.profiles p on p.organization_id = c.organization_id
    where p.id = auth.uid() and p.is_active is distinct from false and c.organization_id = p_org
  )
$$;
revoke all on function public.employee_direct_action_cutover(uuid) from public, anon;
grant execute on function public.employee_direct_action_cutover(uuid) to authenticated;

-- Validate the same native money contract for authenticated sale drafts,
-- browser expenses and service-backed purchases. Keep account state locked
-- until the selected posting is written. Repeat requests read their stored
-- outcome before checking current account availability.
create function public.employee_named_posting(p_org uuid, p_input jsonb, p_paid boolean, p_stored boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_id text := nullif(btrim(p_input->>'payment_account_id'),'');
  v_currency text := nullif(upper(btrim(p_input->>'account_currency')),'');
  v_amount text := nullif(btrim(p_input->>'account_amount'),'');
  v_rate text := nullif(btrim(p_input->>'exchange_rate'),'');
  v_account record;
  v_org jsonb;
  v_books text;
  v_digits integer;
begin
  -- Item lines describe products. No account/tender fields may hide inside
  -- a line or in an extra top-level payment object.
  if exists (
    select 1 from jsonb_each(p_input) as field(key,value)
    where regexp_replace(lower(key),'[-_]','','g') ~ '^(payment|split|tender|account|exchangerate|settlement|allocation|cashreceived)'
      and (key not in ('payment_account_id','account_currency','account_amount','exchange_rate','payment_type','cash_received')
        or jsonb_typeof(value) in ('array','object'))
  ) or exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_input->'lines')='array' then p_input->'lines' else '[]'::jsonb end
      || case when jsonb_typeof(p_input->'items')='array' then p_input->'items' else '[]'::jsonb end) as line(item)
    cross join lateral jsonb_object_keys(case when jsonb_typeof(item)='object' then item else '{}'::jsonb end) as field(key)
    where regexp_replace(lower(key),'[-_]','','g') ~ '^(payment|split|tender|account|exchangerate|settlement|allocation|cashreceived)'
  ) then
    raise exception 'Employee payments support one account only. Split or multiple payments are not supported' using errcode='22023';
  end if;
  if v_id is null then
    if v_currency is not null or v_amount is not null or v_rate is not null then
      raise exception 'Cash payments do not carry account amount fields' using errcode='22023';
    end if;
    return '{}'::jsonb;
  end if;
  if not coalesce(p_paid,false) then
    raise exception 'A named account requires a paid transaction' using errcode='22023';
  end if;
  if v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose a valid payment account' using errcode='22023';
  end if;
  select a.currency,a.is_enabled,a.archived_at into v_account
    from public.payment_accounts a where a.organization_id=p_org and a.id=v_id::uuid for share;
  if not found or v_account.is_enabled is distinct from true or v_account.archived_at is not null
    or v_account.currency is distinct from v_currency then
    raise exception 'Choose an enabled organization account with the matching currency' using errcode='22023';
  end if;
  if v_currency is null or v_currency not in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD') then
    raise exception 'Choose the account currency' using errcode='22023';
  end if;
  v_digits:=case v_currency when 'JPY' then 0 when 'KWD' then 3 else 2 end;
  if v_amount is null or v_amount !~ '^[0-9]{1,13}([.][0-9]{1,3})?$' then
    raise exception 'Enter the exact amount in the account currency' using errcode='22023';
  end if;
  if v_amount::numeric<=0 or scale(v_amount::numeric)>v_digits then
    raise exception 'Enter the exact amount in the account currency' using errcode='22023';
  end if;
  if not p_stored then
    select to_jsonb(o) into v_org from public.organizations o where o.id=p_org;
    select code into v_books from unnest(array[v_org->>'books_currency',
      v_org#>>'{regional_preferences,accountingCurrency}',v_org->>'regional_preferences','PKR']) with ordinality as candidate(code,priority)
      where code in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD') order by priority limit 1;
    if v_currency=v_books then
      if v_rate is not null and v_rate<>'1' then
        raise exception 'Same-currency payments use exchange rate 1' using errcode='22023';
      end if;
      v_rate:='1';
    end if;
  end if;
  if v_rate is null or v_rate !~ '^[0-9]{1,10}([.][0-9]{1,8})?$' then
    raise exception 'Enter the exchange rate for the payment date' using errcode='22023';
  end if;
  if v_rate::numeric<=0 then raise exception 'The exchange rate must be positive' using errcode='22023'; end if;
  return jsonb_build_object('payment_account_id',v_id::uuid,'account_currency',v_currency,
    'account_amount',v_amount::numeric,'exchange_rate',v_rate::numeric);
end;
$$;
revoke all on function public.employee_named_posting(uuid,jsonb,boolean,boolean) from public,anon,authenticated,service_role;

-- Restrictive policies prevent permissive legacy tenant policies from bypassing
-- the action requirement in an activated organization. No policies are dropped.
create policy products_wizard_read on public.products as restrictive for select to authenticated
  using (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'products.view'));
create policy products_wizard_create on public.products as restrictive for insert to authenticated
  with check (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'products.create',true));
create policy products_wizard_update on public.products as restrictive for update to authenticated
  using (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'products.update')
    or public.employee_direct_action_allowed(organization_id,'products.delete'))
  with check (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'products.update')
    or public.employee_direct_action_allowed(organization_id,'products.delete'));
create policy products_wizard_delete on public.products as restrictive for delete to authenticated
  using (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'products.delete'));
create policy expenses_wizard_create on public.expenses as restrictive for insert to authenticated
  with check (not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'expenses.create',true));

-- The Products screen archives via UPDATE. A delete-only employee cannot
-- update prices or stock by including additional fields in that request.
create function public.guard_product_wizard_update()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_archiving boolean := old.is_active is distinct from false and new.is_active is false;
  v_editing boolean := not v_archiving or
    (to_jsonb(old) - array['is_active','updated_at']) is distinct from (to_jsonb(new) - array['is_active','updated_at']);
begin
  if current_user = 'authenticated' and public.employee_direct_action_cutover(old.organization_id)
    and ((v_archiving and not public.employee_direct_action_allowed(old.organization_id,'products.delete'))
      or (v_editing and not public.employee_direct_action_allowed(old.organization_id,'products.update')))
  then raise exception 'Product action access required' using errcode = '42501'; end if;
  return new;
end;
$$;
create trigger guard_product_wizard_update before update on public.products
  for each row execute function public.guard_product_wizard_update();
revoke all on function public.guard_product_wizard_update() from public, anon, authenticated;

-- Export candidates for owner review. Explicit sales sub-tools are respected.
-- Leave role defaults, legacy booleans, and existing wizard choices out.
create view public.employee_legacy_grant_candidates with (security_invoker = true) as
with staff as (
  select e.organization_id,e.id as employee_id,coalesce(sp.granted_sections,'{}'::text[]) as ticks
  from public.employees e join public.profiles p on p.id=e.profile_id and p.organization_id=e.organization_id
  left join public.staff_permissions sp on sp.profile_id=p.id and sp.organization_id=e.organization_id
  where e.status='active' and e.is_active is distinct from false and p.is_active is distinct from false and p.role <> 'owner'
), explicit as (
  select *, 'sales'=any(ticks) as has_sales
  from staff
)
select s.organization_id,s.employee_id,m.action_id,m.settings
from explicit s cross join lateral (values
  ('sales.create', '{"customer_scope":"assigned","auto_approve":false}'::jsonb,
    has_sales and (not ('sales:configured'=any(ticks)) or ticks && array['sales:invoice','sales:orders'])),
  ('sales.view_own', '{"customer_scope":"assigned"}'::jsonb,
    has_sales and (not ('sales:configured'=any(ticks)) or ticks && array['sales:history','sales:orders','sales:report','sales:loadform','sales:invoices'])),
  ('sales.return', '{"customer_scope":"assigned"}'::jsonb, has_sales and 'sales:returns'=any(ticks)),
  ('customers.view', '{}'::jsonb, ticks && array['customers','customer-credit','customer-payments','sales']),
  ('products.view', '{}'::jsonb, ticks && array['products','inventory']),
  ('purchases.view', '{}'::jsonb, 'purchases'=any(ticks)),
  ('suppliers.view', '{}'::jsonb, 'suppliers'=any(ticks)),
  ('routes.view_own', '{}'::jsonb, 'routes'=any(ticks)),
  ('territories.view_own', '{}'::jsonb, 'territories'=any(ticks))
) m(action_id, settings, applies)
where m.applies and not exists (
  select 1 from public.employee_action_grants g where g.organization_id=s.organization_id and g.employee_id=s.employee_id and g.action_id=m.action_id
);
revoke all on public.employee_legacy_grant_candidates from public, anon, authenticated;
grant select on public.employee_legacy_grant_candidates to service_role;

-- Explicitly reviewed IDs only. Existing wizard grants always win.
create function public.apply_reviewed_legacy_employee_grants(
  p_org uuid, p_employee uuid, p_revision integer, p_actions text[]
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_existing jsonb;
  v_new jsonb;
begin
  if coalesce(cardinality(p_actions),0) = 0 then
    raise exception 'No reviewed actions supplied' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('action_id', action_id, 'settings', settings)) into v_new
    from public.employee_legacy_grant_candidates
    where organization_id = p_org and employee_id = p_employee and action_id = any(p_actions);
  if coalesce(jsonb_array_length(v_new),0) <> cardinality(p_actions) then
    raise exception 'The reviewed candidate list changed' using errcode = '22023';
  end if;
  v_existing := public.read_employee_action_access(p_org,p_employee)->'grants';
  return public.save_employee_action_access(p_org,p_employee,p_revision,v_existing || v_new);
end;
$$;
revoke all on function public.apply_reviewed_legacy_employee_grants(uuid,uuid,integer,text[]) from public, anon, authenticated;
grant execute on function public.apply_reviewed_legacy_employee_grants(uuid,uuid,integer,text[]) to service_role;

-- Validate and snapshot the ordered invoice tender. The invoice writer
-- compares the total after computing it from products, discounts and tax.
create function public.invoice_payment_parts(p_org uuid,p_parts jsonb,p_stored boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_part jsonb;
  v_account jsonb;
  v_result jsonb:='[]';
  v_label text;
  v_method text;
  v_books text;
begin
  if jsonb_typeof(p_parts) is distinct from 'array' then
    raise exception 'Multiple payment lines are required' using errcode='22023';
  end if;
  if jsonb_array_length(p_parts) not between 2 and 50 then
    raise exception 'Enter between two and fifty payment lines' using errcode='22023';
  end if;
  select to_jsonb(o) into v_account from public.organizations o where o.id=p_org;
  select code into v_books from unnest(array[v_account->>'books_currency',
    v_account#>>'{regional_preferences,accountingCurrency}',v_account->>'regional_preferences','PKR'])
    with ordinality as x(code,priority)
    where code in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD') order by priority limit 1;
  for v_part in select value from jsonb_array_elements(p_parts) loop
    if jsonb_typeof(v_part) is distinct from 'object' or not (v_part?'payment_account_id')
      or v_part-array['amount','payment_account_id','account_currency','account_amount','exchange_rate','method','label']<>'{}'
      or coalesce(v_part->>'amount','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
      or (v_part->>'amount')::numeric<=0 then
      raise exception 'Each payment needs an exact positive amount and a selected account' using errcode='22023';
    end if;
    v_account:=public.employee_named_posting(p_org,v_part-array['amount','method','label'],true,p_stored);
    if v_account='{}' then
      v_account:='{"payment_account_id":null}'::jsonb;
      v_label:='Cash';
      v_method:='cash';
    else
      select a.display_name,a.account_type into v_label,v_method from public.payment_accounts a
        where a.organization_id=p_org and a.id=(v_account->>'payment_account_id')::uuid;
      if not p_stored and round((v_account->>'account_amount')::numeric*(v_account->>'exchange_rate')::numeric,
        case v_books when 'JPY' then 0 when 'KWD' then 3 else 2 end)<>(v_part->>'amount')::numeric then
        raise exception 'An account amount and exchange rate do not match its payment line' using errcode='22023';
      end if;
    end if;
    if p_stored then
      v_label:=v_part->>'label';
      v_method:=v_part->>'method';
    end if;
    v_result:=v_result || jsonb_build_array(v_account || jsonb_build_object('amount',v_part->>'amount',
      'label',v_label,'method',v_method));
  end loop;
  return v_result;
end;
$$;
revoke all on function public.invoice_payment_parts(uuid,jsonb,boolean) from public,anon,authenticated,service_role;

create function public.assert_invoice_payment_total(p_parts jsonb,p_total numeric)
returns void language plpgsql set search_path='' as $$
begin
  if p_total is null or (select sum((part->>'amount')::numeric) from jsonb_array_elements(p_parts) part)
    is distinct from p_total then
    raise exception 'Payment lines must match the exact invoice total' using errcode='22023';
  end if;
end;
$$;
revoke all on function public.assert_invoice_payment_total(jsonb,numeric) from public,anon,authenticated,service_role;

commit;
