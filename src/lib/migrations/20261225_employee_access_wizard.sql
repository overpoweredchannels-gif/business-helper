-- Requires 20261213_employee_action_permissions.sql, 20261225_employee_assignment_selection.sql,
-- and production_phase9_atomic_collections.sql. Apply only after approval.
begin;

alter table public.employees add column action_access_revision integer check (action_access_revision > 0);

create function public.guard_employee_access_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op = 'INSERT' and new.action_access_revision is not null)
      or (tg_op = 'UPDATE' and new.action_access_revision is distinct from old.action_access_revision) then
      raise exception using errcode = '42501', message = 'Action access is server-managed.';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_employee_access_revision before insert or update on public.employees
  for each row execute function public.guard_employee_access_revision();
revoke all on function public.guard_employee_access_revision() from public, anon, authenticated;

create function public.read_employee_action_access(p_org uuid, p_employee uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('revision', coalesce(e.action_access_revision,0), 'grants',
    coalesce((select jsonb_agg(jsonb_build_object('action_id', g.action_id, 'settings', g.settings) order by g.action_id)
      from public.employee_action_grants g where g.organization_id = p_org and g.employee_id = e.id), '[]'::jsonb))
  from public.employees e where e.organization_id = p_org and e.id = p_employee
$$;

-- The trusted API validates against the registry before calling this function.
-- Revision and complete replacement commit together, including an empty grant set.
create function public.save_employee_action_access(p_org uuid, p_employee uuid, p_revision integer, p_grants jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_revision integer;
begin
  update public.employees e set action_access_revision = coalesce(e.action_access_revision,0) + 1
  where e.organization_id = p_org and e.id = p_employee and e.status = 'active' and e.is_active is distinct from false
    and coalesce(e.action_access_revision,0) = p_revision and exists (
      select 1 from public.profiles p where p.id = e.profile_id and p.organization_id = p_org
        and p.is_active is distinct from false and p.role <> 'owner'
    ) returning e.action_access_revision into v_revision;
  if not found then return null; end if;
  delete from public.employee_action_grants where organization_id = p_org and employee_id = p_employee;
  insert into public.employee_action_grants (organization_id,employee_id,action_id,settings)
    select p_org,p_employee,g.action_id,g.settings from jsonb_to_recordset(p_grants) as g(action_id text, settings jsonb);
  return v_revision;
end;
$$;

revoke all on function public.read_employee_action_access(uuid,uuid), public.save_employee_action_access(uuid,uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.read_employee_action_access(uuid,uuid), public.save_employee_action_access(uuid,uuid,integer,jsonb) to service_role;

create function public.record_granted_collection(p_actor uuid, p_row jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_input public.collections := jsonb_populate_record(null::public.collections, p_row);
  v_collection public.collections%rowtype;
  v_employee uuid;
  v_settings jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_input.organization_id::text, 0));
  select e.id into v_employee from public.employees e join public.profiles p on p.id = e.profile_id
  where e.organization_id = v_input.organization_id and e.profile_id = p_actor
    and e.status = 'active' and e.is_active is distinct from false and e.action_access_revision is not null
    and p.organization_id = e.organization_id and p.is_active is distinct from false for update of e;
  select settings into v_settings from public.employee_action_grants
    where organization_id = v_input.organization_id and employee_id = v_employee and action_id = 'collections.create';
  if coalesce(v_settings->>'collection_scope', '') not in ('own', 'all') or
      (v_settings->>'collection_scope' = 'own' and
        (v_employee is distinct from v_input.employee_id or not public.employee_may_read_customer(v_input.organization_id, v_input.customer_id, p_actor))) or
      not exists (select 1 from public.employees e where e.organization_id = v_input.organization_id and e.id = v_input.employee_id
        and e.status = 'active' and e.is_active is distinct from false) or
      not exists (select 1 from public.customers c where c.organization_id = v_input.organization_id and c.id = v_input.customer_id and c.is_active = true) or
      (v_input.visit_id is not null and not exists (select 1 from public.customer_visits v where v.organization_id = v_input.organization_id
        and v.id = v_input.visit_id and v.employee_id = v_input.employee_id and v.customer_id = v_input.customer_id))
  then raise exception using errcode = '42501', message = 'The collection is outside your access scope.'; end if;

  insert into public.collections (organization_id,employee_id,customer_id,visit_id,amount,method,reference_number,
      cheque_date,cheque_bank,bank_transfer_ref,notes,status)
    values (v_input.organization_id,v_input.employee_id,v_input.customer_id,v_input.visit_id,v_input.amount,v_input.method,v_input.reference_number,
      v_input.cheque_date,v_input.cheque_bank,v_input.bank_transfer_ref,v_input.notes,'pending')
    returning * into v_collection;
  if v_settings->'auto_approve' = 'true'::jsonb then
    return public.process_collection_decision(v_input.organization_id,v_collection.id,p_actor,'approve')->'collection';
  end if;
  return to_jsonb(v_collection);
end;
$$;
revoke all on function public.record_granted_collection(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.record_granted_collection(uuid,jsonb) to service_role;

-- Existing client policies permit own-row inserts and updates without action
-- grants. Keep all collection access behind the signed-in application routes.
alter table public.collections enable row level security;
create policy collections_server_only on public.collections as restrictive
  for all to anon, authenticated using (false) with check (false);
revoke all on public.collections from public, anon, authenticated;
grant select, insert, update, delete on public.collections to service_role;
commit;
