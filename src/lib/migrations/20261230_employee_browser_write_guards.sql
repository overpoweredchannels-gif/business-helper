-- Requires 20261229_employee_create_approvals.sql. Idempotent: safe to re-run
-- (create or replace functions, drop-if-exists policies/triggers, transforms
-- skipped when already applied). Legacy policy behavior is
-- unchanged outside the database pilot. Existing expense rows retain NULL
-- attribution and are visible for reconciliation only to the pilot owner.
begin;
alter table public.expenses add column if not exists created_by_profile_id uuid;

-- Canonical definition also created by 20261227; repeated here with
-- create or replace so this file succeeds even when 20261227 was only
-- partially applied in production (function missing, wizard_customer_read
-- below depends on it). Idempotent: safe on re-run.
create or replace function public.employee_sales_customer_allowed(p_org uuid, p_action text, p_customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with actor_grant as (
    select public.current_employee_action_grant(p_org,p_action)#>'{grant,settings}' as settings
  )
  select exists (select 1 from public.profiles where id=auth.uid() and organization_id=p_org and role='owner' and is_active is distinct from false)
    or exists (select 1 from actor_grant where jsonb_typeof(settings)='object'
      and case when p_action='sales.create' then jsonb_typeof(settings->'auto_approve')='boolean'
        and settings-array['customer_scope','auto_approve']='{}'::jsonb
      else p_action in ('sales.view_own','sales.view_all','sales.return') and settings-'customer_scope'='{}'::jsonb end
      and (settings->>'customer_scope'='all' or (settings->>'customer_scope'='assigned'
        and public.employee_may_read_customer(p_org,p_customer,auth.uid()))))
$$;
revoke all on function public.employee_sales_customer_allowed(uuid,text,uuid) from public, anon;
grant execute on function public.employee_sales_customer_allowed(uuid,text,uuid) to authenticated;

create or replace function public.employee_wizard_validate_create_links(p_org uuid,p_action text,p_input jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_action='expenses.create' then
    if (p_input->>'supplier_id' is not null and not exists(select 1 from public.suppliers where id=(p_input->>'supplier_id')::uuid and organization_id=p_org))
      or (p_input->>'customer_id' is not null and not exists(select 1 from public.customers where id=(p_input->>'customer_id')::uuid and organization_id=p_org))
      or (p_input->>'purchase_transaction_id' is not null and not exists(select 1 from public.purchase_transactions
        where id=(p_input->>'purchase_transaction_id')::uuid and organization_id=p_org and (p_input->>'supplier_id' is null or supplier_id=(p_input->>'supplier_id')::uuid)))
      or (p_input->>'sales_transaction_id' is not null and not exists(select 1 from public.sales_transactions
        where id=(p_input->>'sales_transaction_id')::uuid and organization_id=p_org and (p_input->>'customer_id' is null or customer_id=(p_input->>'customer_id')::uuid))) then
      raise exception 'An expense link is outside this workspace or does not match' using errcode='22023';
    end if;
  elsif p_action='products.create' and (
    (p_input->>'brand_id' is not null and not exists(select 1 from public.brands where id=(p_input->>'brand_id')::uuid and organization_id=p_org))
    or (p_input->>'category_id' is not null and not exists(select 1 from public.categories where id=(p_input->>'category_id')::uuid and organization_id=p_org))
  ) then raise exception 'Product category or brand is outside this workspace' using errcode='22023';
  end if;
end;
$$;
revoke all on function public.employee_wizard_validate_create_links(uuid,text,jsonb) from public,anon,authenticated;

create or replace function public.guard_employee_browser_expense() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null and public.employee_direct_action_cutover(new.organization_id) then
    perform public.employee_wizard_validate_create_links(new.organization_id,'expenses.create',to_jsonb(new));
    if new.created_by_profile_id is null or not public.employee_direct_action_allowed(new.organization_id,'ownership.manage') then
      new.created_by_profile_id:=auth.uid();
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_employee_browser_expense on public.expenses;
create trigger guard_employee_browser_expense before insert on public.expenses
for each row execute function public.guard_employee_browser_expense();
revoke all on function public.guard_employee_browser_expense() from public,anon,authenticated;

do $migration$
declare v_before text; v_after text;
begin
  v_before:=pg_get_functiondef('public.get_expense_request_status(text)'::regprocedure);
  v_after:=replace(v_before,$old$  if not found then return jsonb_build_object('status', 'unknown'); end if;$old$,
    $new$  if not found or (public.employee_direct_action_cutover(v_org)
    and not public.employee_direct_action_allowed(v_org,'ownership.manage')
    and (v_exp.created_by_profile_id is distinct from v_actor or not public.employee_direct_action_allowed(v_org,'expenses.create')))
    then return jsonb_build_object('status', 'unknown'); end if;$new$);
  if v_after=v_before and position('employee_direct_action_cutover(v_org)' in v_before)=0 then
    raise exception 'Unrecognized expense status response';
  end if;
  if v_after<>v_before then execute v_after; end if;

  v_before:=pg_get_functiondef('public.get_purchase_request_status(text)'::regprocedure);
  v_after:=replace(v_before,$old$  select * into v_tx from public.purchase_transactions$old$,
    $new$  if public.employee_direct_action_cutover(v_org) then
    if not public.employee_direct_action_allowed(v_org,'purchases.create') then
      return jsonb_build_object('status','unknown');
    end if;
    if exists(select 1 from public.employee_create_requests where organization_id=v_org and action_id='purchases.create'
      and request_key=p_request_key and profile_id=v_actor and status='pending') then
      return jsonb_build_object('status','pending_approval');
    end if;
  end if;
  select * into v_tx from public.purchase_transactions$new$);
  if v_after=v_before and position('employee_create_requests' in v_before)=0 then
    raise exception 'Unrecognized purchase status lookup';
  end if;
  if v_after<>v_before then execute v_after; end if;
end;
$migration$;

drop policy if exists wizard_expense_read on public.expenses;
create policy wizard_expense_read on public.expenses as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'ownership.manage')
  or (created_by_profile_id=auth.uid() and public.employee_direct_action_allowed(organization_id,'expenses.create'))
);

create or replace function public.employee_wizard_browser_owner(p_org uuid) returns boolean
language sql stable set search_path='' as $$
  select not public.employee_direct_action_cutover(p_org) or public.employee_direct_action_allowed(p_org,'ownership.manage')
$$;
revoke all on function public.employee_wizard_browser_owner(uuid) from public,anon;
grant execute on function public.employee_wizard_browser_owner(uuid) to authenticated;

do $policies$
declare v_table text; v_org text;
begin
  for v_table,v_org in select * from (values
    ('territories','organization_id'),('sales_routes','organization_id'),('sales_route_stops','organization_id'),
    ('purchase_orders','organization_id'),
    ('purchase_order_items','(select p.organization_id from public.purchase_orders p where p.id=purchase_order_id)')
  ) t(table_name,org_expression) loop
    execute format('drop policy if exists wizard_owner_insert on public.%I',v_table);
    execute format('drop policy if exists wizard_owner_update on public.%I',v_table);
    execute format('drop policy if exists wizard_owner_delete on public.%I',v_table);
    execute format('create policy wizard_owner_insert on public.%I as restrictive for insert to authenticated with check (public.employee_wizard_browser_owner(%s))',v_table,v_org);
    execute format('create policy wizard_owner_update on public.%I as restrictive for update to authenticated using (public.employee_wizard_browser_owner(%s)) with check (public.employee_wizard_browser_owner(%s))',v_table,v_org,v_org);
    execute format('create policy wizard_owner_delete on public.%I as restrictive for delete to authenticated using (public.employee_wizard_browser_owner(%s))',v_table,v_org);
  end loop;
end;
$policies$;
drop policy if exists wizard_purchase_order_read on public.purchase_orders;
create policy wizard_purchase_order_read on public.purchase_orders as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'purchases.view')
);
drop policy if exists wizard_purchase_order_item_read on public.purchase_order_items;
create policy wizard_purchase_order_item_read on public.purchase_order_items as restrictive for select to authenticated using (
  exists(select 1 from public.purchase_orders where id=purchase_order_id)
);
drop policy if exists wizard_expense_update on public.expenses;
create policy wizard_expense_update on public.expenses as restrictive for update to authenticated
  using (public.employee_wizard_browser_owner(organization_id)) with check (public.employee_wizard_browser_owner(organization_id));
drop policy if exists wizard_expense_delete on public.expenses;
create policy wizard_expense_delete on public.expenses as restrictive for delete to authenticated using (public.employee_wizard_browser_owner(organization_id));
alter policy products_wizard_create on public.products with check (public.employee_wizard_browser_owner(organization_id));
alter policy expenses_wizard_create on public.expenses with check (public.employee_wizard_browser_owner(organization_id));

create or replace function public.employee_field_scope_matches(p_org uuid,p_kind text,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  with member as (
    select e.id,e.assigned_route_id,e.assigned_territory_id,e.customer_assignment_mode from public.employees e
      join public.profiles p on p.id=e.profile_id and p.organization_id=e.organization_id
    where p.id=auth.uid() and e.organization_id=p_org and p.is_active is distinct from false
      and e.status='active' and e.is_active is distinct from false
  ), legacy as (
    select r.id from public.sales_routes r join member m on r.assigned_salesman_id=m.id
    where r.organization_id=p_org and r.is_active=true limit 2
  )
  select (select count(*) from member)=1 and exists (
    select 1 from member m left join public.sales_routes r on r.organization_id=p_org and (
      r.id=m.assigned_route_id or (m.assigned_route_id is null and m.customer_assignment_mode is null
        and (select count(*) from legacy)=1 and r.id in (select id from legacy))
    ) where case p_kind when 'routes' then r.id=p_id when 'territories' then coalesce(m.assigned_territory_id,r.territory_id)=p_id else false end
  )
$$;
revoke all on function public.employee_field_scope_matches(uuid,text,uuid) from public,anon;
grant execute on function public.employee_field_scope_matches(uuid,text,uuid) to authenticated;
drop policy if exists wizard_territory_read on public.territories;
create policy wizard_territory_read on public.territories as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'territories.view_all')
  or (public.employee_direct_action_allowed(organization_id,'territories.view_own') and public.employee_field_scope_matches(organization_id,'territories',id))
);
drop policy if exists wizard_route_read on public.sales_routes;
create policy wizard_route_read on public.sales_routes as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'routes.view_all')
  or (public.employee_direct_action_allowed(organization_id,'routes.view_own') and public.employee_field_scope_matches(organization_id,'routes',id))
);
drop policy if exists wizard_route_stop_read on public.sales_route_stops;
create policy wizard_route_stop_read on public.sales_route_stops as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'routes.view_all')
  or (public.employee_direct_action_allowed(organization_id,'routes.view_own') and public.employee_field_scope_matches(organization_id,'routes',route_id)
    and (customer_id is null or public.may_read_assigned_customer(organization_id,customer_id)))
);

drop policy if exists wizard_supplier_read on public.suppliers;
create policy wizard_supplier_read on public.suppliers as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'suppliers.view')
);
drop policy if exists wizard_supplier_create on public.suppliers;
create policy wizard_supplier_create on public.suppliers as restrictive for insert to authenticated with check (
  public.employee_wizard_browser_owner(organization_id)
);
drop policy if exists wizard_supplier_modify on public.suppliers;
create policy wizard_supplier_modify on public.suppliers as restrictive for update to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'suppliers.update')
  or public.employee_direct_action_allowed(organization_id,'suppliers.delete')
) with check (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'suppliers.update')
  or public.employee_direct_action_allowed(organization_id,'suppliers.delete')
);
drop policy if exists wizard_supplier_delete on public.suppliers;
create policy wizard_supplier_delete on public.suppliers as restrictive for delete to authenticated using (
  public.employee_wizard_browser_owner(organization_id)
);
drop policy if exists wizard_customer_create on public.customers;
create policy wizard_customer_create on public.customers as restrictive for insert to authenticated with check (
  public.employee_wizard_browser_owner(organization_id)
);
drop policy if exists wizard_customer_read on public.customers;
create policy wizard_customer_read on public.customers as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'customers.view')
  or public.employee_direct_action_allowed(organization_id,'customers.create') or public.employee_direct_action_allowed(organization_id,'customers.update')
  or public.employee_direct_action_allowed(organization_id,'customers.delete')
  or public.employee_sales_customer_allowed(organization_id,'sales.create',id)
  or public.employee_sales_customer_allowed(organization_id,'sales.view_own',id)
  or public.employee_sales_customer_allowed(organization_id,'sales.view_all',id)
);
drop policy if exists wizard_customer_modify on public.customers;
create policy wizard_customer_modify on public.customers as restrictive for update to authenticated using (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'customers.update')
  or public.employee_direct_action_allowed(organization_id,'customers.delete')
) with check (
  not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,'customers.update')
  or public.employee_direct_action_allowed(organization_id,'customers.delete')
);
drop policy if exists wizard_customer_delete on public.customers;
create policy wizard_customer_delete on public.customers as restrictive for delete to authenticated using (
  public.employee_wizard_browser_owner(organization_id)
);

create or replace function public.guard_employee_browser_record() returns trigger language plpgsql set search_path='' as $$
declare
  v_old jsonb:=to_jsonb(old);
  v_new jsonb:=to_jsonb(new);
  v_feature text:=tg_table_name;
begin
  if current_user<>'authenticated' or public.employee_wizard_browser_owner(new.organization_id) then return new; end if;
  if tg_op='UPDATE' and new.organization_id is distinct from old.organization_id then
    raise exception 'Workspace cannot be changed' using errcode='42501';
  end if;
  if v_feature='products' then
    if (tg_op='INSERT' and coalesce((v_new->>'current_stock')::numeric,0)<>0)
      or (tg_op='UPDATE' and (v_new->'current_stock') is distinct from (v_old->'current_stock')) then
      raise exception 'Stock changes require an inventory operation' using errcode='42501';
    end if;
    return new;
  end if;
  if tg_op='UPDATE' then
    if (v_new->'outstanding_balance') is distinct from (v_old->'outstanding_balance') then
      raise exception 'Balances must be changed through the ledger' using errcode='42501';
    end if;
    if (v_new-array['is_active','deleted_at','updated_at']) is distinct from (v_old-array['is_active','deleted_at','updated_at'])
       and not public.employee_direct_action_allowed(new.organization_id,v_feature || '.update') then
      raise exception 'Edit access required' using errcode='42501';
    end if;
    if ((v_new->'is_active') is distinct from (v_old->'is_active') or (v_new->'deleted_at') is distinct from (v_old->'deleted_at'))
      and not public.employee_direct_action_allowed(new.organization_id,v_feature || '.delete') then
      raise exception 'Archive access required' using errcode='42501';
    end if;
  end if;
  if v_feature='customers' and (
    (v_new->>'assigned_salesman_id') is distinct from (v_old->>'assigned_salesman_id')
    or (v_new->>'assigned_territory_id') is distinct from (v_old->>'assigned_territory_id')
  ) and not public.employee_direct_action_allowed(new.organization_id,'customers.assign') then
    raise exception 'Assignment access required' using errcode='42501';
  end if;
  return new;
end;
$$;
drop trigger if exists employee_browser_record_guard on public.products;
create trigger employee_browser_record_guard before insert or update on public.products for each row execute function public.guard_employee_browser_record();
drop trigger if exists employee_browser_record_guard on public.customers;
create trigger employee_browser_record_guard before insert or update on public.customers for each row execute function public.guard_employee_browser_record();
drop trigger if exists employee_browser_record_guard on public.suppliers;
create trigger employee_browser_record_guard before insert or update on public.suppliers for each row execute function public.guard_employee_browser_record();
revoke all on function public.guard_employee_browser_record() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
