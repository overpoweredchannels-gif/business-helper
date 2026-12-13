begin;

-- A composite foreign key makes cross-organization grants impossible.
create unique index employees_action_grants_org_id_idx
  on public.employees (organization_id, id);

create table public.employee_action_grants (
  organization_id uuid not null,
  employee_id uuid not null,
  action_id text not null check (action_id ~ '^[a-z_]+\.[a-z_]+$'),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  primary key (organization_id, employee_id, action_id),
  foreign key (organization_id, employee_id)
    references public.employees (organization_id, id) on delete cascade
);

create table public.employee_permission_shadow_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_id uuid,
  action_id text not null check (action_id ~ '^[a-z_]+\.[a-z_]+$'),
  route text not null check (route ~ '^/api/[a-z_/-]+(\[[a-z_]+\][a-z_/-]*)?$'),
  method text not null check (method in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE')),
  legacy_allowed boolean not null,
  proposed_allowed boolean,
  reason text not null check (reason in (
    'allowed', 'inactive_employee', 'no_employee', 'owner_only', 'no_grant',
    'invalid_settings', 'scope_missing', 'scope_denied', 'lookup_failed'
  )),
  recorded_at timestamptz not null default now(),
  check (proposed_allowed is null or legacy_allowed <> proposed_allowed)
);

create index employee_permission_shadow_log_org_recorded_idx
  on public.employee_permission_shadow_log (organization_id, recorded_at);

alter table public.employee_action_grants enable row level security;
alter table public.employee_permission_shadow_log enable row level security;

-- Supabase can give newly created public tables default API-role privileges.
-- Revoke them explicitly. There are no client policies on either table.
revoke all on public.employee_action_grants, public.employee_permission_shadow_log
  from public, anon, authenticated, service_role;
grant select on public.employee_action_grants to service_role;
grant insert on public.employee_permission_shadow_log to service_role;

commit;
