begin;

alter table public.employees add column duty_hours jsonb;
alter table public.employees add constraint employee_duty_hours_valid check (
  duty_hours is null or (
    jsonb_typeof(duty_hours) = 'object'
    and duty_hours ? 'duty_start' and duty_hours ? 'duty_end'
    and duty_hours - 'duty_start' - 'duty_end' = '{}'::jsonb
    and coalesce(duty_hours->>'duty_start', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and coalesce(duty_hours->>'duty_end', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and (duty_hours->>'duty_end') > (duty_hours->>'duty_start')
  )
);

create or replace function public.start_employee_duty(
  p_organization_id uuid,
  p_profile_id uuid,
  p_started_at timestamptz,
  p_start_latitude double precision default null,
  p_start_longitude double precision default null,
  p_start_accuracy double precision default null,
  p_device_name text default null
)
returns table (
  duty_session_id uuid,
  attendance_record_id uuid,
  started_at timestamptz,
  scheduled_end_at timestamptz,
  timezone_name text,
  created boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_working_hours jsonb;
  v_schedule record;
  v_employee_id uuid;
  v_existing_session public.staff_duty_sessions%rowtype;
  v_existing_attendance public.attendance_records%rowtype;
  v_attendance_id uuid;
  v_session_id uuid;
  v_late_minutes integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_organization_id::text || ':' || p_profile_id::text));
  perform public.close_expired_duty_sessions(p_started_at);

  select working_hours into v_working_hours
  from public.organizations
  where id = p_organization_id;

  if not found then
    raise exception 'Organization not found';
  end if;

  select id into v_employee_id
  from public.employees
  where organization_id = p_organization_id
    and profile_id = p_profile_id
    and is_active is not false
    and status = 'active'
  limit 1;

  if v_employee_id is null then
    raise exception 'No active employee record is linked to this profile';
  end if;

  select coalesce(v_working_hours, '{}'::jsonb) || coalesce(e.duty_hours, '{}'::jsonb)
    into v_working_hours from public.employees e where e.id = v_employee_id;

  select * into v_schedule
  from public.tradeos_duty_schedule(p_started_at, v_working_hours);

  select * into v_existing_session
  from public.staff_duty_sessions
  where organization_id = p_organization_id
    and profile_id = p_profile_id
    and status = 'on_duty'
  order by staff_duty_sessions.started_at desc
  limit 1
  for update;

  if v_existing_session.id is not null then
    update public.staff_duty_sessions
    set
      scheduled_end_at = coalesce(v_existing_session.scheduled_end_at, v_schedule.scheduled_end_at),
      timezone_snapshot = coalesce(v_existing_session.timezone_snapshot, v_schedule.timezone_name),
      device_name = coalesce(p_device_name, v_existing_session.device_name),
      device_status = 'tracking',
      last_error = null,
      updated_at = p_started_at
    where id = v_existing_session.id;

    return query select
      v_existing_session.id,
      v_existing_session.attendance_record_id,
      v_existing_session.started_at,
      coalesce(v_existing_session.scheduled_end_at, v_schedule.scheduled_end_at),
      coalesce(v_existing_session.timezone_snapshot, v_schedule.timezone_name),
      false;
    return;
  end if;

  if not v_schedule.is_working_day then
    raise exception 'Duty cannot start on a configured non-working day';
  end if;

  if p_started_at >= v_schedule.scheduled_end_at then
    raise exception 'Duty cannot start after today''s scheduled cutoff';
  end if;

  select * into v_existing_attendance
  from public.attendance_records
  where organization_id = p_organization_id
    and employee_id = v_employee_id
    and date = v_schedule.local_date
  for update;

  if v_existing_attendance.duty_end is not null then
    raise exception 'Duty has already ended today. A manager must correct or reopen attendance.';
  end if;

  v_late_minutes := greatest(
    floor(extract(epoch from (p_started_at - v_schedule.scheduled_start_at)) / 60)::integer,
    0
  );

  insert into public.attendance_records (
    organization_id,
    employee_id,
    date,
    status,
    duty_start,
    scheduled_start,
    scheduled_end,
    late_minutes,
    notes,
    updated_at
  ) values (
    p_organization_id,
    v_employee_id,
    v_schedule.local_date,
    case when v_late_minutes > 0 then 'late' else 'present' end,
    p_started_at,
    v_schedule.scheduled_start_at,
    v_schedule.scheduled_end_at,
    v_late_minutes,
    case
      when p_start_latitude is not null and p_start_longitude is not null
        then format('Duty start lat:%s, lng:%s', p_start_latitude, p_start_longitude)
      else null
    end,
    p_started_at
  )
  on conflict (organization_id, employee_id, date) do update
  set
    status = case when excluded.late_minutes > 0 then 'late' else 'present' end,
    duty_start = coalesce(public.attendance_records.duty_start, excluded.duty_start),
    scheduled_start = excluded.scheduled_start,
    scheduled_end = excluded.scheduled_end,
    late_minutes = excluded.late_minutes,
    notes = coalesce(public.attendance_records.notes, excluded.notes),
    updated_at = excluded.updated_at
  returning id into v_attendance_id;

  insert into public.staff_duty_sessions (
    organization_id,
    profile_id,
    status,
    started_at,
    start_latitude,
    start_longitude,
    start_accuracy,
    attendance_record_id,
    scheduled_end_at,
    timezone_snapshot,
    device_name,
    device_status,
    notes,
    updated_at
  ) values (
    p_organization_id,
    p_profile_id,
    'on_duty',
    p_started_at,
    p_start_latitude,
    p_start_longitude,
    p_start_accuracy,
    v_attendance_id,
    v_schedule.scheduled_end_at,
    v_schedule.timezone_name,
    p_device_name,
    'tracking',
    case when p_device_name is not null then 'Device: ' || p_device_name else null end,
    p_started_at
  )
  returning id into v_session_id;

  return query select
    v_session_id,
    v_attendance_id,
    p_started_at,
    v_schedule.scheduled_end_at,
    v_schedule.timezone_name,
    true;
end;
$$;

-- The existing scheduler closes sessions using their saved cutoff. Overrides
-- apply on the next clock-in and never rewrite attendance history.
revoke all on function public.start_employee_duty(uuid, uuid, timestamptz, double precision, double precision, double precision, text) from public, anon, authenticated;
grant execute on function public.start_employee_duty(uuid, uuid, timestamptz, double precision, double precision, double precision, text) to service_role;

create function public.set_employee_card_status(p_org uuid, p_employee uuid, p_status text)
returns boolean language plpgsql set search_path = '' as $$
declare
  employee public.employees%rowtype;
  employee_profile uuid;
begin
  if p_status is null or p_status not in ('active', 'inactive', 'archived') then return false; end if;
  select e.profile_id into employee_profile from public.employees e
    where e.id = p_employee and e.organization_id = p_org;
  if not found then return false; end if;
  if employee_profile is not null then
    perform pg_advisory_xact_lock(hashtext(p_org::text || ':' || employee_profile::text));
  end if;
  select * into employee from public.employees e
    where e.id = p_employee and e.organization_id = p_org for update;
  if not found then return false; end if;
  if employee.status = 'archived' then return p_status = 'archived'; end if;
  if employee.profile_id is distinct from employee_profile then return false; end if;
  if employee.profile_id is not null and not exists (
    select 1 from public.profiles p where p.id = employee.profile_id and p.organization_id = p_org and p.role <> 'owner'
  ) then return false; end if;
  if p_status = 'active' and (employee.profile_id is null or employee.invite_status not in ('accepted', 'none')) then
    return false;
  end if;
  update public.employees e
    set status = p_status, is_active = (p_status = 'active'), updated_at = now(),
        invite_status = case when p_status = 'archived' and e.invite_status = 'pending' then 'revoked' else e.invite_status end,
        invite_code = case when p_status = 'archived' then null else e.invite_code end,
        invite_expires_at = case when p_status = 'archived' then null else e.invite_expires_at end,
        invite_claim_id = case when p_status = 'archived' then null else e.invite_claim_id end,
        invite_claimed_at = case when p_status = 'archived' then null else e.invite_claimed_at end
    where e.id = p_employee and e.organization_id = p_org;
  if employee.profile_id is not null then
    update public.profiles p set is_active = (p_status = 'active')
      where p.id = employee.profile_id and p.organization_id = p_org;
    if p_status <> 'active' then
      perform public.stop_employee_duty(p_org, employee.profile_id, now(), 'manual_stop');
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.set_employee_card_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_employee_card_status(uuid, uuid, text) to service_role;

create function public.keep_archived_employee()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'archived' and (new.status is distinct from 'archived' or new.is_active is distinct from false
     or new.profile_id is distinct from old.profile_id) then
    raise exception 'Archived employee records cannot be reactivated' using errcode = '42501';
  end if;
  if current_user in ('anon', 'authenticated') and new.duty_hours is distinct from old.duty_hours then
    raise exception 'Duty times are server-managed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger keep_archived_employee before update on public.employees
  for each row execute function public.keep_archived_employee();
revoke all on function public.keep_archived_employee() from public, anon, authenticated;

create function public.keep_archived_profile_inactive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'DELETE' or (new.is_active and old.is_active is distinct from true)) and exists (
    select 1 from public.organizations o where o.id = old.organization_id
  ) and exists (
    select 1 from public.employees e where e.organization_id = old.organization_id
      and e.profile_id = old.id and e.status = 'archived'
  ) then
    raise exception 'Archived employee profiles must be retained and inactive' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger keep_archived_profile_inactive before delete or update of is_active on public.profiles
  for each row execute function public.keep_archived_profile_inactive();
revoke all on function public.keep_archived_profile_inactive() from public, anon, authenticated;

revoke delete on public.employees from public, anon, authenticated;
revoke select on public.employees from public, anon, authenticated;
revoke select (cnic) on public.employees from public, anon, authenticated;
-- Retain reads of ordinary columns under the existing policies. Sensitive
-- fields are returned by the authenticated owner routes using service access.
do $$
declare allowed text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into allowed
    from information_schema.columns where table_schema = 'public' and table_name = 'employees'
    and column_name not in ('cnic', 'hidden_email', 'invite_code', 'invite_claim_id');
  execute 'grant select (' || allowed || ') on public.employees to authenticated';
end;
$$;

commit;
