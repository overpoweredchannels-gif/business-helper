-- Business Settings Slice 06E — account selection on sales, purchases,
-- collections and staff sale drafts (additive only).
-- QA first: tradeos-test (ref rtfowunsyrdygyvubnvs), verify, then production.
-- Run AFTER 20261224_payment_posting_foundation.sql (needs payment_accounts
-- unique(organization_id,id) + validate_payment_account_posting()).
--
-- Same contract as 06B: NULL payment_account_id = built-in Cash / legacy
-- unspecified (controlled meaning, NO backfill); account_amount +
-- account_currency + exchange_rate record the actual native movement,
-- never silently converted. payment_type / method stay separate concepts.
--
-- Ledger note (no double count): a cash/card sale already creates a
-- customer_payments tender row, and an approved collection creates a
-- customer_payments row too. The app copies the selection onto that
-- settlement row, and the per-account ledger counts the settlement row
-- (06B rule: account attaches to the settlement record). These header
-- columns record the choice made at entry / on the draft. A paid-at-entry
-- purchase has NO supplier_payments row, so purchase_transactions is the
-- settlement record there and the ledger counts it directly.

alter table public.sales_transactions
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);
alter table public.purchase_transactions
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);
alter table public.collections
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);
alter table public.sales_orders
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);

-- Tenant-safe composite FKs + all-or-nothing native movement fields,
-- same pattern as 20261224_payment_posting_foundation.sql.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_transactions_account_fk') then
    alter table public.sales_transactions add constraint sales_transactions_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_transactions_account_fk') then
    alter table public.purchase_transactions add constraint purchase_transactions_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'collections_account_fk') then
    alter table public.collections add constraint collections_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_account_fk') then
    alter table public.sales_orders add constraint sales_orders_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_transactions_account_fields') then
    alter table public.sales_transactions add constraint sales_transactions_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_transactions_account_fields') then
    alter table public.purchase_transactions add constraint purchase_transactions_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'collections_account_fields') then
    alter table public.collections add constraint collections_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_account_fields') then
    alter table public.sales_orders add constraint sales_orders_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
end $$;

create index if not exists sales_transactions_account_idx
  on public.sales_transactions (organization_id, payment_account_id, sale_date);
create index if not exists purchase_transactions_account_idx
  on public.purchase_transactions (organization_id, payment_account_id, purchase_date);
create index if not exists collections_account_idx
  on public.collections (organization_id, payment_account_id, created_at);
create index if not exists sales_orders_account_idx
  on public.sales_orders (organization_id, payment_account_id);

-- Reuse the 06B guard: new postings only on an enabled, unarchived
-- account of this organization whose native currency matches.
drop trigger if exists sales_transactions_account_guard on public.sales_transactions;
create trigger sales_transactions_account_guard
  before insert or update of payment_account_id, account_currency on public.sales_transactions
  for each row execute function public.validate_payment_account_posting();
drop trigger if exists purchase_transactions_account_guard on public.purchase_transactions;
create trigger purchase_transactions_account_guard
  before insert or update of payment_account_id, account_currency on public.purchase_transactions
  for each row execute function public.validate_payment_account_posting();
drop trigger if exists collections_account_guard on public.collections;
create trigger collections_account_guard
  before insert or update of payment_account_id, account_currency on public.collections
  for each row execute function public.validate_payment_account_posting();
drop trigger if exists sales_orders_account_guard on public.sales_orders;
create trigger sales_orders_account_guard
  before insert or update of payment_account_id, account_currency on public.sales_orders
  for each row execute function public.validate_payment_account_posting();

notify pgrst, 'reload schema';
