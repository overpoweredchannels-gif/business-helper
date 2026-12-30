-- Repair: production sale submit refused with
--   column "request_id" does not exist
-- (Umair screenshot 2026-12-31 00:18 PKT: online cash sale, queue notice
-- showing that exact reason after PR #87 surfaced the real refusal).
--
-- Production check 2026-12-31: public.sales_transactions.request_id
-- ALREADY exists (uuid, nullable, unique index present), so that table
-- is not the source. The other request_id the sale RPCs touch first is
-- public.employee_sale_approval_requests.request_id:
-- employee_sale_write calls read_employee_sale_approval_request()
-- (select ... where organization_id = p_org and request_id = p_request)
-- before the sales_transactions replay lookup whenever the org is on
-- the employee-action cutover or the sale carries payment_parts, and
-- get_sales_invoice_request_status() checks the same table in its
-- guard. If that table pre-exists in production from a partial/older
-- install without request_id (create table if not exists in
-- 20261227_employee_action_sales_cutover.sql then silently keeps the
-- old shape), every sale submit rolls back with exactly this error and
-- nothing records.
--
-- This repair is additive and idempotent, safe to re-run, no data
-- touched, no function bodies replaced:
--   1. sales_transactions idempotency columns (phase 13) re-asserted.
--   2. employee_sale_approval_requests created with the full cutover
--      schema if missing; if it already exists, every column the RPCs
--      read/write is added if missing (defaults keep existing rows
--      valid), plus the (organization_id, request_id) unique index the
--      primary key would have provided, RLS on, grants revoked to
--      match the cutover file.
--
-- Apply on production Supabase ("trade os", ref lhqmtgrstvwtysfjjmhz)
-- SQL Editor, verbatim, whole file in one run. Verify the project ref
-- in the editor URL first. Do not run a truncated subset: the earlier
-- partial run (sales_transactions only) was a no-op and did not fix
-- the sale.
begin;

alter table public.sales_transactions
  add column if not exists request_id uuid,
  add column if not exists request_fingerprint text,
  add column if not exists cash_received numeric(14,2) not null default 0,
  add column if not exists change_due numeric(14,2) not null default 0;

create unique index if not exists sales_transactions_org_request_id_uidx
  on public.sales_transactions (organization_id, request_id)
  where request_id is not null;

create table if not exists public.employee_sale_approval_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null,
  created_by_profile_id uuid not null,
  request_input jsonb not null,
  posting_snapshot jsonb not null default '{}'::jsonb,
  sales_order_id uuid not null,
  order_number text not null,
  primary key (organization_id, request_id)
);

-- Pre-existing table from a partial/older install: add every column
-- the cutover RPCs use. Defaults only backfill rows that predate the
-- column; new inserts always supply real values.
alter table public.employee_sale_approval_requests
  add column if not exists organization_id uuid,
  add column if not exists request_id uuid,
  add column if not exists created_by_profile_id uuid,
  add column if not exists request_input jsonb not null default '{}'::jsonb,
  add column if not exists posting_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists sales_order_id uuid,
  add column if not exists order_number text not null default '';

create unique index if not exists employee_sale_approval_requests_org_request_uidx
  on public.employee_sale_approval_requests (organization_id, request_id)
  where request_id is not null;

alter table public.employee_sale_approval_requests enable row level security;
revoke all on public.employee_sale_approval_requests from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;

-- Verification (run right after; expect both tables to list request_id
-- uuid, and both unique indexes):
--   select table_name, column_name, data_type, is_nullable
--   from information_schema.columns
--   where table_schema = 'public'
--     and ((table_name = 'sales_transactions'
--           and column_name in ('request_id', 'request_fingerprint',
--                               'cash_received', 'change_due'))
--       or (table_name = 'employee_sale_approval_requests'
--           and column_name in ('organization_id', 'request_id',
--                               'created_by_profile_id', 'request_input',
--                               'posting_snapshot', 'sales_order_id',
--                               'order_number')))
--   order by table_name, column_name;
--   select indexname from pg_indexes
--   where schemaname = 'public'
--     and indexname in ('sales_transactions_org_request_id_uidx',
--                       'employee_sale_approval_requests_org_request_uidx');
-- Then in the app: Sync now / save a cash sale in OP TRADERS and confirm
-- it records with an invoice number and no waiting-to-sync notice. If a
-- different column error appears, that exact message is the next
-- missing object; do not call sync PASS until a sale records.
