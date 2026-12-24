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
-- Do not overwrite wizard choices or infer sensitive mutations from broad roles.
create view public.employee_legacy_grant_candidates with (security_invoker = true) as
with staff as (
  select e.organization_id,e.id as employee_id,p.role,coalesce(sp.granted_sections,'{}'::text[]) as ticks,
    coalesce(sp.can_create_sales,false) as legacy_sales
  from public.employees e join public.profiles p on p.id=e.profile_id and p.organization_id=e.organization_id
  left join public.staff_permissions sp on sp.profile_id=p.id and sp.organization_id=e.organization_id
  where e.status='active' and e.is_active is distinct from false and p.is_active is distinct from false and p.role <> 'owner'
), explicit as (
  select *, case when cardinality(ticks)>0 then 'sales'=any(ticks) else legacy_sales end as has_sales
  from staff
)
select s.organization_id,s.employee_id,m.action_id,m.settings
from explicit s cross join lateral (values
  ('sales.create', '{"customer_scope":"assigned","auto_approve":false}'::jsonb,
    has_sales and (not ('sales:configured'=any(ticks)) or ticks && array['sales:invoice','sales:orders'])),
  ('sales.view_own', '{"customer_scope":"assigned"}'::jsonb,
    has_sales and (not ('sales:configured'=any(ticks)) or ticks && array['sales:history','sales:orders','sales:report','sales:loadform','sales:invoices'])),
  ('sales.return', '{"customer_scope":"assigned"}'::jsonb, has_sales and 'sales:returns'=any(ticks)),
  ('customers.view', '{}'::jsonb, ticks && array['customers','customer-credit','customer-payments','sales']
    or role in ('salesman','field_officer','delivery_rider','collection_officer')),
  ('products.view', '{}'::jsonb, ticks && array['products','inventory']),
  ('purchases.view', '{}'::jsonb, 'purchases'=any(ticks)),
  ('suppliers.view', '{}'::jsonb, 'suppliers'=any(ticks)),
  ('routes.view_own', '{}'::jsonb, true),
  ('territories.view_own', '{}'::jsonb, role in ('salesman','field_officer','delivery_rider','collection_officer')),
  ('visits.record_own', '{}'::jsonb, role in ('salesman','field_officer','delivery_rider','collection_officer'))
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

commit;
