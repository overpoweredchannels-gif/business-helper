-- Business Settings Slice 10 — web restore, replace model.
-- Umair approved 25 Dec 2026: "Haan, replace wala tareeqa theek ae".
-- QA first: tradeos-test (ref rtfowunsyrdygyvubnvs), verify, then production.
-- Additive only: one service-role-only function. The replace itself is
-- ONE transaction: validate -> lock -> delete org rows child-first ->
-- insert backup rows parent-first -> reconcile counts. Any failure
-- rolls back, current data unchanged. Corrupt / cross-tenant files are
-- rejected in the API before this is called, and re-checked here.

create or replace function public.restore_organization_backup(
  p_organization_id uuid,
  p_actor_profile_id uuid,
  p_organization jsonb,
  p_tables jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- Parent-first insert order for the web-backup whitelist.
  v_insert_order text[] := array[
    'brands','categories','territories','sales_routes','role_definitions',
    'customers','suppliers','products','customer_product_prices','employees',
    'sales_route_stops','employee_action_grants','staff_permissions',
    'payment_accounts','sales_transactions','sales_items','sales_orders',
    'sales_order_items','purchase_transactions','purchase_items',
    'purchase_orders','purchase_order_items','customer_payments',
    'customer_payment_allocations','supplier_payments',
    'supplier_payment_allocations','collections','expenses',
    'payment_account_transfers','drawer_events','sales_returns',
    'sales_return_items','purchase_returns','purchase_return_items',
    'inventory_transactions','attendance_records','leave_requests',
    'customer_visits','sales_targets','tasks','notifications',
    'customer_feedback','historical_records','print_templates','audit_logs'
  ];
  v_table text;
  v_rows jsonb;
  v_count integer;
  v_expected integer;
  v_counts jsonb := '{}'::jsonb;
  v_fk record;
  v_cols text;
  v_set text;
  v_self_cols text[];
begin
  if p_organization_id is null or p_actor_profile_id is null
     or p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'restore.invalidInput' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_tables) k
             where k <> all (v_insert_order)) then
    raise exception 'restore.unknownTable' using errcode = '22023';
  end if;

  -- Serialize restores and lock the org row.
  perform pg_advisory_xact_lock(hashtextextended('restore:' || p_organization_id::text, 0));
  perform 1 from public.organizations where id = p_organization_id for update;
  if not found then raise exception 'restore.organizationNotFound' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.profiles
     where id = p_actor_profile_id and organization_id = p_organization_id
       and role = 'owner' and is_active is distinct from false
  ) then
    raise exception 'restore.forbidden' using errcode = '42501';
  end if;
  if p_organization is not null
     and (p_organization->>'id') is distinct from p_organization_id::text then
    raise exception 'restore.crossTenant' using errcode = '22023';
  end if;

  -- Stage rows; reject cross-tenant rows before touching live data.
  create temp table restore_stage (table_name text, row jsonb) on commit drop;
  foreach v_table in array v_insert_order loop
    v_rows := coalesce(p_tables->v_table, '[]'::jsonb);
    if jsonb_typeof(v_rows) <> 'array' then
      raise exception 'restore.invalidTable:%', v_table using errcode = '22023';
    end if;
    if to_regclass('public.' || v_table) is null and jsonb_array_length(v_rows) > 0 then
      raise exception 'restore.missingTable:%', v_table using errcode = '22023';
    end if;
    insert into restore_stage
      select v_table, r from jsonb_array_elements(v_rows) r;
  end loop;
  if exists (
    select 1 from restore_stage
     where row ? 'organization_id'
       and row->>'organization_id' is not null
       and row->>'organization_id' <> p_organization_id::text
  ) then
    raise exception 'restore.crossTenant' using errcode = '22023';
  end if;

  -- Profiles are excluded from the backup (credentials never travel).
  -- A staged reference to a since-deleted profile is nulled when the
  -- column allows it, otherwise that history row is dropped.
  for v_fk in
    select c.conrelid::regclass::text as tbl, a.attname as col,
           a.attnotnull as not_null
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and array_length(c.conkey, 1) = 1
       and c.confrelid = 'public.profiles'::regclass
       and c.conrelid::regclass::text = any (
         select 'public.' || t from unnest(v_insert_order) t)
  loop
    v_table := replace(v_fk.tbl, 'public.', '');
    if v_fk.not_null then
      delete from restore_stage s
       where s.table_name = v_table
         and s.row->>v_fk.col is not null
         and not exists (select 1 from public.profiles p
                          where p.id::text = s.row->>v_fk.col);
    else
      update restore_stage s
         set row = jsonb_set(s.row, array[v_fk.col], 'null'::jsonb)
       where s.table_name = v_table
         and s.row->>v_fk.col is not null
         and not exists (select 1 from public.profiles p
                          where p.id::text = s.row->>v_fk.col);
    end if;
  end loop;

  -- Lock every existing whitelist table against concurrent writes and
  -- silence user triggers (balance sync, guards) for the replace;
  -- foreign keys stay enforced. DDL here is transactional.
  foreach v_table in array v_insert_order loop
    if to_regclass('public.' || v_table) is not null then
      execute format('lock table public.%I in exclusive mode', v_table);
      execute format('alter table public.%I disable trigger user', v_table);
    end if;
  end loop;

  -- Delete current org rows child-first (reverse insert order).
  for i in reverse array_length(v_insert_order, 1)..1 loop
    v_table := v_insert_order[i];
    if to_regclass('public.' || v_table) is not null
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = v_table
                      and column_name = 'organization_id') then
      execute format('delete from public.%I where organization_id = $1', v_table)
        using p_organization_id;
    end if;
  end loop;

  -- Insert backup rows parent-first, only columns that exist here.
  foreach v_table in array v_insert_order loop
    if to_regclass('public.' || v_table) is null then continue; end if;
    select count(*) into v_expected from restore_stage where table_name = v_table;
    if v_expected = 0 then
      v_counts := v_counts || jsonb_build_object(v_table, 0);
      continue;
    end if;
    select string_agg(quote_ident(column_name), ',') into v_cols
      from information_schema.columns
     where table_schema = 'public' and table_name = v_table
       and is_generated = 'NEVER';
    -- Nullable self-references (category tree) are stripped for the
    -- insert and restored by update below, so row order cannot fail.
    select coalesce(array_agg(a.attname), '{}') into v_self_cols
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and array_length(c.conkey, 1) = 1
       and c.conrelid = ('public.' || v_table)::regclass
       and c.confrelid = c.conrelid and not a.attnotnull;
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)',
      v_table, v_cols, v_cols, v_table)
    using (
      select coalesce(jsonb_agg(
        (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
           from jsonb_each(s.row) e(k, v)
          where k in (select column_name from information_schema.columns
                       where table_schema = 'public' and table_name = v_table
                         and is_generated = 'NEVER')
            and k <> all (v_self_cols))
        || case when exists (select 1 from information_schema.columns
                              where table_schema = 'public' and table_name = v_table
                                and column_name = 'organization_id')
                then jsonb_build_object('organization_id', p_organization_id)
                else '{}'::jsonb end
      ), '[]'::jsonb)
      from restore_stage s where s.table_name = v_table
    );
    get diagnostics v_count = row_count;
    if v_count <> v_expected then
      raise exception 'restore.countMismatch:%', v_table using errcode = '22023';
    end if;
    v_counts := v_counts || jsonb_build_object(v_table, v_count);
    foreach v_set in array v_self_cols loop
      execute format(
        'update public.%I t set %I = (s.row->>%L)::uuid '
        'from restore_stage s where s.table_name = %L '
        'and t.id::text = s.row->>''id'' and s.row->>%L is not null',
        v_table, v_set, v_set, v_table, v_set);
    end loop;
  end loop;

  -- Restore organization settings to match the backup (id/created kept).
  if p_organization is not null then
    select string_agg(format('%I = r.%I', column_name, column_name), ', ')
      into v_set
      from information_schema.columns
     where table_schema = 'public' and table_name = 'organizations'
       and is_generated = 'NEVER'
       and column_name not in ('id', 'created_at')
       and p_organization ? column_name;
    if v_set is not null then
      execute format(
        'update public.organizations o set %s '
        'from jsonb_populate_record(null::public.organizations, $1) r '
        'where o.id = $2', v_set)
      using p_organization, p_organization_id;
    end if;
  end if;

  foreach v_table in array v_insert_order loop
    if to_regclass('public.' || v_table) is not null then
      execute format('alter table public.%I enable trigger user', v_table);
    end if;
  end loop;

  return v_counts;
end;
$$;

revoke all on function public.restore_organization_backup(uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.restore_organization_backup(uuid, uuid, jsonb, jsonb)
  to service_role;

notify pgrst, 'reload schema';
