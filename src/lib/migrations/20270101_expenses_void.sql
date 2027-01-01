-- Expenses: void instead of hard delete. Additive/idempotent.
alter table public.expenses
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by_profile_id uuid,
  add column if not exists void_reason text,
  add column if not exists updated_at timestamptz,
  add column if not exists updated_by_profile_id uuid;
create index if not exists expenses_org_date_idx on public.expenses (organization_id, expense_date desc);
create index if not exists expenses_org_type_idx on public.expenses (organization_id, expense_type);
