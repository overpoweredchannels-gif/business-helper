-- Owner inventory adjustment: profiles.id is auth uid for owners; auth_user_id may be null.
create or replace function public.has_inventory_permission(uid uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from public.profiles p left join public.staff_permissions sp on sp.profile_id=p.id and sp.organization_id=p.organization_id where (p.id=uid or p.auth_user_id=uid) and (p.role='owner' or coalesce(sp.can_manage_inventory,false)));
$$;
notify pgrst,'reload schema';
