-- Install with the employee action cutover disabled and no organizations enrolled.
begin;

do $migration$
declare
  v_rpc regprocedure;
  v_source text;
  v_after text;
  v_count integer := 0;
begin
  -- Supported deployments use UUID product IDs. Guard the old integer
  -- overload too if it is still installed, so it cannot bypass the grant.
  for v_rpc in select p.oid::regprocedure from pg_proc p join pg_namespace n
    on n.oid=p.pronamespace where n.nspname='public' and p.proname='adjust_inventory'
  loop
    v_source := pg_get_functiondef(v_rpc);
    v_after := replace(v_source,
      $old$if not public.has_inventory_permission(auth.uid()) then$old$,
      $new$if not exists (select 1 from public.profiles p where p.id=auth.uid()
        and p.organization_id=p_organization_id and p.is_active is distinct from false) then
      raise exception 'Active organization membership required' using errcode='42501';
    end if;
    p_created_by := auth.uid();
    if public.employee_direct_action_cutover(p_organization_id) then
      if not public.employee_direct_action_allowed(p_organization_id,'ownership.manage')
        and (public.current_employee_action_grant(p_organization_id,'inventory.adjust')#>'{grant,settings}')
          is distinct from '{}'::jsonb then
        raise exception 'Stock adjustment access required' using errcode='42501';
      end if;
    elsif not public.has_inventory_permission(auth.uid()) then$new$);
    if v_after=v_source then raise exception 'Unrecognized inventory adjustment guard in %',v_rpc; end if;
    execute v_after;
    execute format('revoke execute on function %s from public,anon',v_rpc);
    v_count:=v_count+1;
  end loop;
  if v_count=0 then raise exception 'Inventory adjustment RPC is missing'; end if;
end;
$migration$;

notify pgrst,'reload schema';
commit;
