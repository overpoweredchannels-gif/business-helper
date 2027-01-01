-- Invoice Generator already-printed mark (1 Jan 2027).
-- Additive/idempotent. Apply QA (tradeos-test) then production (trade os)
-- before or with the deploy that ships the tick-select Invoice Generator.
-- The app works before this is applied: invoice queries fall back to the
-- pre-migration select and printed marks are kept on the device
-- (localStorage) until these columns exist, then they persist here and
-- show on every device. No backfill: existing invoices start unprinted.
alter table public.sales_transactions
  add column if not exists invoice_printed_at timestamptz,
  add column if not exists invoice_print_count integer not null default 0,
  add column if not exists invoice_last_printed_by_profile_id uuid;

create index if not exists sales_transactions_org_printed_idx
  on public.sales_transactions (organization_id, invoice_printed_at);

-- Post-apply verification (run manually to confirm):
-- select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'sales_transactions'
--     and column_name like 'invoice_print%';
