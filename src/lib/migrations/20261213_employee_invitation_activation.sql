begin;

alter table public.employees
  add column invite_claim_id uuid,
  add column invite_claimed_at timestamptz,
  add column invite_auth_pending boolean not null default false;

-- Replace outstanding links issued under the old 72-hour/plaintext scheme.
-- Accepted accounts are left alone. Old role invitations remain historical.
update public.employees
set invite_code = null,
    invite_expires_at = null,
    invite_status = case when invite_status = 'pending' then 'expired' else invite_status end,
    status = case when status = 'archived' then status else 'inactive' end,
    is_active = false
where invite_status in ('pending', 'expired', 'revoked');

-- Previously accepted links are no longer needed for lookup.
update public.employees set invite_code = null where invite_status = 'accepted' and invite_code is not null;

alter table public.employees add constraint employee_invitation_inactive_check
  check (invite_status not in ('pending', 'expired', 'revoked') or (status <> 'active' and not is_active));

create function public.guard_employee_invite_columns()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.invite_status <> 'none' or new.invite_code is not null or new.invite_expires_at is not null
       or new.invite_claim_id is not null or new.invite_claimed_at is not null or new.invite_auth_pending
       or new.profile_id is not null or new.hidden_email is not null or new.login_id is not null then
      raise exception 'Employee invitation data is server-managed' using errcode = '42501';
    end if;
  elsif row(new.invite_status, new.invite_code, new.invite_expires_at, new.invite_claim_id,
            new.invite_claimed_at, new.invite_auth_pending, new.profile_id, new.hidden_email, new.login_id)
        is distinct from
        row(old.invite_status, old.invite_code, old.invite_expires_at, old.invite_claim_id,
            old.invite_claimed_at, old.invite_auth_pending, old.profile_id, old.hidden_email, old.login_id)
     or (old.invite_status <> 'none' and new.organization_id is distinct from old.organization_id) then
    raise exception 'Employee invitation data is server-managed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_employee_invite_columns
  before insert or update on public.employees for each row execute function public.guard_employee_invite_columns();

-- Block staff settings and other profile writers from bypassing acceptance.
create function public.guard_unaccepted_employee_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.is_active is distinct from old.is_active and new.is_active is not false
      or new.role is distinct from old.role
      or new.organization_id is distinct from old.organization_id
      or new.email is distinct from old.email
      or new.login_id is distinct from old.login_id
      or new.auth_user_id is distinct from old.auth_user_id)
     and exists (select 1 from public.employees e where e.profile_id = old.id
                 and e.invite_status in ('pending', 'expired', 'revoked')) then
    raise exception 'Employee invitation must be accepted first' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_unaccepted_employee_profile
  before update of is_active, role, organization_id, email, login_id, auth_user_id on public.profiles
  for each row execute function public.guard_unaccepted_employee_profile();

-- Deny previously interrupted invitations that may have activated the profile
-- before recording acceptance. Limit this to linked, non-owner staff accounts.
update public.profiles p set is_active = false
where p.role <> 'owner' and p.is_active is distinct from false
  and exists (select 1 from public.employees e where e.profile_id = p.id
    and e.organization_id = p.organization_id and e.hidden_email = p.email
    and e.invite_status in ('pending', 'expired', 'revoked'));

create function public.link_employee_invite(p_employee uuid, p_org uuid, p_user uuid, p_hash text, p_login text, p_email text)
returns timestamptz language sql set search_path = '' as $$
  update public.employees e
  set profile_id = p_user, login_id = p_login, hidden_email = p_email,
      invite_code = p_hash, invite_status = 'pending', invite_expires_at = now() + interval '24 hours',
      status = 'inactive', is_active = false, updated_at = now()
  where e.id = p_employee and e.organization_id = p_org and e.profile_id is null
    and e.status <> 'archived' and e.invite_status in ('none', 'expired')
    and exists (select 1 from public.profiles p where p.id = p_user and p.auth_user_id = p.id
      and p.organization_id = p_org and p.email = p_email and p.login_id = p_login
      and p.role = 'staff' and p.is_active = false)
  returning e.invite_expires_at;
$$;

create function public.rotate_employee_invite(p_employee uuid, p_org uuid, p_hash text)
returns timestamptz language sql set search_path = '' as $$
  update public.employees e
  set invite_code = p_hash, invite_status = 'pending',
      invite_expires_at = now() + interval '24 hours', invite_claim_id = null, invite_claimed_at = null,
      status = 'inactive', is_active = false, updated_at = now()
  where e.id = p_employee and e.organization_id = p_org
    and e.status <> 'archived' and e.invite_status in ('pending', 'expired')
    and (e.invite_claimed_at is null or e.invite_claimed_at <= now() - interval '5 minutes')
    and exists (select 1 from public.profiles p where p.id = e.profile_id and p.auth_user_id = p.id
      and p.organization_id = e.organization_id and p.email = e.hidden_email and p.login_id = e.login_id
      and p.role <> 'owner' and p.is_active = false)
  returning e.invite_expires_at;
$$;

create function public.claim_employee_invite(p_hash text, p_org uuid, p_claim uuid)
returns table (employee_id uuid, org_id uuid, user_id uuid, email text, login_id text)
language sql set search_path = '' as $$
  update public.employees e
  set invite_claim_id = p_claim, invite_claimed_at = now()
  where e.invite_code = p_hash and (p_org is null or e.organization_id = p_org)
    and e.invite_status = 'pending' and e.invite_expires_at > now() and e.status = 'inactive'
    and (e.invite_claimed_at is null or e.invite_claimed_at <= now() - interval '5 minutes')
    and exists (select 1 from public.profiles p where p.id = e.profile_id and p.auth_user_id = p.id
      and p.organization_id = e.organization_id and p.email = e.hidden_email and p.login_id = e.login_id
      and p.role <> 'owner' and p.is_active = false)
  returning e.id, e.organization_id, e.profile_id, e.hidden_email, e.login_id;
$$;

create function public.finish_employee_invite(p_employee uuid, p_org uuid, p_claim uuid, p_activate boolean)
returns boolean language plpgsql set search_path = '' as $$
declare
  employee public.employees%rowtype;
begin
  if not p_activate then
    update public.employees e set invite_claim_id = null, invite_claimed_at = null
    where e.id = p_employee and e.organization_id = p_org and e.invite_claim_id = p_claim;
    return found;
  end if;

  update public.employees e
  set invite_status = 'accepted', invite_code = null, invite_expires_at = null,
      invite_claim_id = null, invite_claimed_at = null, invite_auth_pending = true,
      status = 'active', is_active = true, updated_at = now()
  where e.id = p_employee and e.organization_id = p_org and e.invite_claim_id = p_claim
    and e.invite_status = 'pending' and e.invite_expires_at > now() and e.status = 'inactive'
  returning e.* into employee;
  if not found then return false; end if;

  update public.profiles p set is_active = true
  where p.id = employee.profile_id and p.auth_user_id = p.id and p.organization_id = p_org
    and p.email = employee.hidden_email and p.login_id = employee.login_id
    and p.role <> 'owner' and p.is_active = false;
  if not found then
    raise exception 'Employee profile is unavailable';
  end if;

  insert into public.notifications
    (organization_id, recipient_profile_id, category, title, body, entity_type, entity_id)
  select p_org, p.id, 'general', 'Employee joined',
         employee.full_name || ' accepted their invitation.', 'employee', employee.id::text
  from public.profiles p
  where p.organization_id = p_org and p.role = 'owner' and p.is_active is not false;
  return true;
end;
$$;

revoke all on function public.guard_employee_invite_columns(), public.guard_unaccepted_employee_profile(),
  public.link_employee_invite(uuid, uuid, uuid, text, text, text),
  public.rotate_employee_invite(uuid, uuid, text), public.claim_employee_invite(text, uuid, uuid),
  public.finish_employee_invite(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.link_employee_invite(uuid, uuid, uuid, text, text, text),
  public.rotate_employee_invite(uuid, uuid, text),
  public.claim_employee_invite(text, uuid, uuid),
  public.finish_employee_invite(uuid, uuid, uuid, boolean) to service_role;

commit;
