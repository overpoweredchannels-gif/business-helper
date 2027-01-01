-- Load Form delivery tracking (2027-01-01). Additive/idempotent only.
--
-- A confirmed sale starts undelivered (delivery_status NULL reads as
-- 'undelivered' in the app, so existing rows need no backfill). Marking a
-- load form loaded stamps loaded_at/loaded_by + the vehicle/driver that
-- took the goods; marking delivered stamps delivered_at/delivered_by.
-- Until this runs, load-form reads fall back to undelivered and only the
-- mark-loaded write reports setup-needed; nothing else changes.
alter table public.sales_transactions
  add column if not exists delivery_status text,
  add column if not exists loaded_at timestamptz,
  add column if not exists loaded_by_profile_id uuid,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivered_by_profile_id uuid,
  add column if not exists load_vehicle_number text,
  add column if not exists load_driver_name text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_transactions_delivery_status_check') then
    alter table public.sales_transactions add constraint sales_transactions_delivery_status_check
      check (delivery_status is null or delivery_status in ('undelivered', 'loaded', 'delivered'));
  end if;
end $$;

create index if not exists sales_transactions_org_delivery_idx
  on public.sales_transactions (organization_id, delivery_status, sale_date desc);
