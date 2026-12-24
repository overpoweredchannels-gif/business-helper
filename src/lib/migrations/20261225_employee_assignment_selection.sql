-- Apply before deploying the Employees assignment editor. Existing rows keep legacy resolution.
begin;

alter table public.employees add column customer_assignment_mode text
  check (customer_assignment_mode in ('selected', 'route_only', 'route_all'));

create function public.guard_employee_assignment_mode()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op = 'INSERT' and new.customer_assignment_mode is not null)
      or (tg_op = 'UPDATE' and new.customer_assignment_mode is distinct from old.customer_assignment_mode) then
      raise exception using errcode = '42501', message = 'Assignment mode is server-managed.';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_employee_assignment_mode before insert or update on public.employees
  for each row execute function public.guard_employee_assignment_mode();
revoke all on function public.guard_employee_assignment_mode() from public, anon, authenticated;

create function public.save_employee_assignment(
  p_org uuid, p_employee uuid, p_territory uuid, p_route uuid, p_mode text, p_customers uuid[]
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_route public.sales_routes%rowtype;
  v_territory uuid := p_territory;
  v_ids uuid[] := coalesce(p_customers, '{}'::uuid[]);
begin
  if p_mode is null or p_mode not in ('selected', 'route_only', 'route_all') then
    raise exception using errcode = '22023', message = 'Choose a valid assignment mode.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text, 0));
  perform 1 from public.employees where organization_id = p_org and id = p_employee and status <> 'archived' for update;
  if not found then raise exception using errcode = 'P0002', message = 'Employee not found.'; end if;
  if p_route is not null then
    select * into v_route from public.sales_routes where organization_id = p_org and id = p_route for update;
    if not found or v_route.territory_id is null or (v_territory is not null and v_territory <> v_route.territory_id) then
      raise exception using errcode = '22023', message = 'The selected route must belong to the selected territory.';
    end if;
    v_territory := v_route.territory_id;
  end if;
  if v_territory is not null and not exists (
    select 1 from public.territories where organization_id = p_org and id = v_territory
  ) then raise exception using errcode = '22023', message = 'Territory not found.'; end if;

  if p_mode = 'route_only' then
    v_ids := '{}'::uuid[];
  elsif p_mode = 'route_all' then
    select coalesce(array_agg(c.id), '{}'::uuid[]) into v_ids from public.customers c
    where c.organization_id = p_org and c.is_active = true and c.assigned_territory_id = v_territory and
      (p_route is null or exists (select 1 from public.sales_route_stops s
        where s.organization_id = p_org and s.route_id = p_route and s.customer_id = c.id));
  elsif exists (
    select 1 from unnest(v_ids) requested(id) where not exists (
      select 1 from public.customers c
      where c.id = requested.id and c.organization_id = p_org and c.is_active = true
        and (c.assigned_territory_id = v_territory
          or (v_territory is null and c.assigned_salesman_id = p_employee))
    )
  ) then raise exception using errcode = '22023', message = 'Selected customers must belong to the employee’s area.'; end if;

  if v_route.assigned_salesman_id is not null and v_route.assigned_salesman_id <> p_employee then
    update public.employees set assigned_route_id = null, updated_at = now()
    where organization_id = p_org and id = v_route.assigned_salesman_id and assigned_route_id = p_route and status <> 'archived';
    update public.customers c set assigned_salesman_id = null, updated_at = now()
    where c.organization_id = p_org and c.assigned_salesman_id = v_route.assigned_salesman_id
      and exists (select 1 from public.sales_route_stops s
        where s.organization_id = p_org and s.route_id = p_route and s.customer_id = c.id);
  end if;

  update public.sales_routes set assigned_salesman_id = null, updated_at = now()
  where organization_id = p_org and assigned_salesman_id = p_employee and id is distinct from p_route;
  update public.sales_routes set assigned_salesman_id = p_employee, updated_at = now()
  where organization_id = p_org and id = p_route and assigned_salesman_id is distinct from p_employee;
  update public.employees set assigned_route_id = p_route, assigned_territory_id = v_territory,
    customer_assignment_mode = p_mode, updated_at = now() where organization_id = p_org and id = p_employee;
  update public.customers set assigned_salesman_id = null, updated_at = now()
  where organization_id = p_org and assigned_salesman_id = p_employee and not (id = any(v_ids));
  update public.customers set assigned_salesman_id = p_employee, updated_at = now()
  where organization_id = p_org and id = any(v_ids) and assigned_salesman_id is distinct from p_employee;

  return jsonb_build_object('employee_id', p_employee, 'territory_id', v_territory, 'route_id', p_route, 'customer_ids', v_ids);
end;
$$;

revoke all on function public.save_employee_assignment(uuid,uuid,uuid,uuid,text,uuid[]) from public, anon, authenticated;
grant execute on function public.save_employee_assignment(uuid,uuid,uuid,uuid,text,uuid[]) to service_role;

-- Replaces the predicate used by 20261224_customer_assignment_reads.sql.
create function public.employee_may_read_customer(p_organization_id uuid, p_customer_id uuid, p_profile uuid)
returns boolean language sql stable set search_path = '' as $$
  with actor as (
    select id, role from public.profiles where id = p_profile and organization_id = p_organization_id and is_active is distinct from false
  ), employee as (
    select e.id, e.assigned_territory_id, e.assigned_route_id, e.customer_assignment_mode
    from public.employees e join actor a on a.id = e.profile_id
    where e.organization_id = p_organization_id and e.status = 'active' and e.is_active is distinct from false
  ), legacy_route as (
    select r.id from public.sales_routes r join employee e on e.id = r.assigned_salesman_id
    where r.organization_id = p_organization_id and r.is_active = true limit 2
  ), effective as (
    select e.*, r.id as route_id, coalesce(e.assigned_territory_id, r.territory_id) as territory_id
    from employee e left join public.sales_routes r on r.organization_id = p_organization_id
      and (r.id = e.assigned_route_id or (e.assigned_route_id is null and e.customer_assignment_mode is null
        and (select count(*) from legacy_route) = 1 and r.id in (select id from legacy_route)))
  )
  select exists (select 1 from actor where role = 'owner') or
    ((select count(*) from employee) = 1 and exists (
      select 1 from public.customers c cross join effective e
      where c.organization_id = p_organization_id and c.id = p_customer_id and c.is_active = true
        and (e.territory_id is null or c.assigned_territory_id = e.territory_id)
        and (c.assigned_salesman_id = e.id or (
          (e.customer_assignment_mode = 'route_only' or (e.customer_assignment_mode is null and not exists (
            select 1 from public.customers d where d.organization_id = p_organization_id
              and d.assigned_salesman_id = e.id and d.is_active = true
          ))) and exists (
            select 1 from public.sales_route_stops s where s.organization_id = p_organization_id
              and s.route_id = e.route_id and s.customer_id = c.id
          )
        ))
    ));
$$;
revoke all on function public.employee_may_read_customer(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.employee_may_read_customer(uuid,uuid,uuid) to service_role;
create or replace function public.may_read_assigned_customer(p_organization_id uuid, p_customer_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.employee_may_read_customer(p_organization_id, p_customer_id, auth.uid())
$$;
revoke all on function public.may_read_assigned_customer(uuid,uuid) from public, anon;
grant execute on function public.may_read_assigned_customer(uuid,uuid) to authenticated;

commit;
