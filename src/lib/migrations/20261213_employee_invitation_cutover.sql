begin;

-- Apply only in the approved rollout, after the additive activation migration.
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

-- Deny previously interrupted invitations that may have activated the profile
-- before recording acceptance. Limit this to linked, non-owner staff accounts.
update public.profiles p set is_active = false
where p.role <> 'owner' and p.is_active is distinct from false
  and exists (select 1 from public.employees e where e.profile_id = p.id
    and e.organization_id = p.organization_id and e.hidden_email = p.email
    and e.invite_status in ('pending', 'expired', 'revoked'));

alter table public.employees validate constraint employee_invitation_inactive_check;

commit;
