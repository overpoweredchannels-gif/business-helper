-- Add customers.last_sale_date (stamped on draft approval + AI sale create).
-- No migration in the repo ever created this column: production already has it
-- (draft approvals succeed there), but tradeos-test does not, so every draft
-- approve on QA fails with 400 "Could not find the 'last_sale_date' column
-- of 'customers' in the schema cache" (found 8 Dec 2026, desktop delay-proxy
-- QA). Idempotent: safe to run on any environment; a no-op where it exists.
alter table public.customers
  add column if not exists last_sale_date timestamptz;
