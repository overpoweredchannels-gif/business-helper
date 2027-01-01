-- Brand-level overselling allow-tick (Umair, 28 Dec 2026): product tick wins,
-- then brand, then category chain; no tick anywhere = sale limited to stock.
alter table public.brands add column if not exists overselling_policy text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'brands_overselling_policy_check') then
    alter table public.brands add constraint brands_overselling_policy_check
      check (overselling_policy is null or overselling_policy in ('allow', 'block'));
  end if;
end $$;

create or replace function public.resolve_overselling_policy(
  p_organization_id uuid,
  p_product_id uuid
) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_policy text;
  v_brand_id uuid;
  v_category_id uuid;
begin
  select overselling_policy, brand_id, category_id
    into v_policy, v_brand_id, v_category_id
  from public.products
  where id = p_product_id and organization_id = p_organization_id;
  if not found then
    raise exception 'resolve_overselling_policy: product % not found in organization %',
      p_product_id, p_organization_id;
  end if;
  if v_policy in ('allow', 'block') then return v_policy; end if;

  if v_brand_id is not null then
    select overselling_policy into v_policy from public.brands
    where id = v_brand_id and organization_id = p_organization_id;
    if v_policy in ('allow', 'block') then return v_policy; end if;
  end if;

  while v_category_id is not null loop
    select overselling_policy, parent_category_id into v_policy, v_category_id
    from public.categories
    where id = v_category_id and organization_id = p_organization_id;
    if not found then exit; end if;
    if v_policy in ('allow', 'block') then return v_policy; end if;
  end loop;

  return 'block';
end;
$$;
revoke execute on function public.resolve_overselling_policy(uuid, uuid) from public;
grant execute on function public.resolve_overselling_policy(uuid, uuid) to authenticated;
grant execute on function public.resolve_overselling_policy(uuid, uuid) to service_role;
