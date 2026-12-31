-- Purchase receipt footer text (Umair, 31 Dec 2026). Sale invoices
-- already use organizations.invoice_footer_note (phase 21); purchase
-- receipts get their own owner-customizable text. Additive/idempotent.
-- Apply QA (tradeos-test) then production (trade os) before deploy.
alter table public.organizations
  add column if not exists purchase_footer_note text;
