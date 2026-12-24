-- Requires separate production approval. These restrictive policies compose
-- with the existing tenant policies. They change reads only.
begin;

create or replace function public.may_read_assigned_customer(p_organization_id uuid, p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with actor as (
    select p.id, p.role from public.profiles p
    where p.id = auth.uid() and p.organization_id = p_organization_id
      and p.is_active is distinct from false
  ), employee as (
    select e.id, e.assigned_territory_id, e.assigned_route_id from public.employees e
    join actor a on a.id = e.profile_id
    where e.organization_id = p_organization_id and e.status = 'active'
      and e.is_active is distinct from false
  ), legacy_route as (
    select r.id from public.sales_routes r join employee e on e.id = r.assigned_salesman_id
    where r.organization_id = p_organization_id and r.is_active = true
    limit 2
  )
  select exists (select 1 from actor where role = 'owner')
    or (select count(*) from employee) = 1 and exists (
      select 1 from public.customers c cross join employee e
      where c.organization_id = p_organization_id and c.id = p_customer_id and c.is_active = true
        and (e.assigned_territory_id is null or e.assigned_territory_id = c.assigned_territory_id)
        and (c.assigned_salesman_id = e.id or (
          not exists (select 1 from public.customers d where d.organization_id = p_organization_id and d.assigned_salesman_id = e.id and d.is_active = true)
          and exists (
            select 1 from public.sales_route_stops stop
            join public.sales_routes route on route.id = stop.route_id and route.organization_id = p_organization_id
            where stop.organization_id = p_organization_id and stop.customer_id = c.id
              and (stop.route_id = e.assigned_route_id or (e.assigned_route_id is null
                and (select count(*) from legacy_route) = 1 and stop.route_id in (select id from legacy_route)))
          )
        ))
    );
$$;

revoke all on function public.may_read_assigned_customer(uuid, uuid) from public, anon;
grant execute on function public.may_read_assigned_customer(uuid, uuid) to authenticated;

drop policy if exists assigned_customer_read on public.customers;
create policy assigned_customer_read on public.customers as restrictive for select to authenticated
  using (public.may_read_assigned_customer(organization_id, id));

drop policy if exists assigned_customer_payment_read on public.customer_payments;
create policy assigned_customer_payment_read on public.customer_payments as restrictive for select to authenticated
  using (public.may_read_assigned_customer(organization_id, customer_id));

drop policy if exists assigned_customer_allocation_read on public.customer_payment_allocations;
create policy assigned_customer_allocation_read on public.customer_payment_allocations as restrictive for select to authenticated
  using (exists (
    select 1 from public.customer_payments payment
    where payment.id = customer_payment_allocations.customer_payment_id
      and payment.organization_id = customer_payment_allocations.organization_id
  ));

-- These security-definer internals resolve the tenant from the customer ID.
-- App reads use authenticated routes. Existing balance triggers run as definer.
revoke execute on function public.customer_derived_outstanding(uuid) from authenticated;
revoke execute on function public.recompute_customer_outstanding_balance(uuid) from authenticated;
grant execute on function public.customer_derived_outstanding(uuid) to service_role;
grant execute on function public.recompute_customer_outstanding_balance(uuid) to service_role;

commit;
