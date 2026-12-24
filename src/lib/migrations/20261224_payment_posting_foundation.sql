-- Business Settings Slice 06B — Payment posting foundation (additive only).
-- QA first: tradeos-test (ref rtfowunsyrdygyvubnvs), verify, then production.
-- Codex 06B cautions: payment_method stays separate from payment_account_id;
-- account attaches to the settlement record (customer_payments /
-- supplier_payments / expenses), never header-only; NULL account = cash /
-- legacy unspecified (controlled meaning, NO backfill); dual amounts —
-- amount stays books-currency accounting amount, account_amount +
-- account_currency + exchange_rate record the actual native movement,
-- never silently converted.
-- Requires 20261223_payment_accounts.sql (unique(organization_id,id)).

alter table public.customer_payments
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);
alter table public.supplier_payments
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);
alter table public.expenses
  add column if not exists payment_account_id uuid,
  add column if not exists account_currency text,
  add column if not exists account_amount numeric(16,3),
  add column if not exists exchange_rate numeric(18,8);

-- Tenant-safe composite FKs: an account from another organization can
-- never be attached (unique(organization_id,id) reserve from 06A R12).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'customer_payments_account_fk') then
    alter table public.customer_payments add constraint customer_payments_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'supplier_payments_account_fk') then
    alter table public.supplier_payments add constraint supplier_payments_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_account_fk') then
    alter table public.expenses add constraint expenses_account_fk
      foreign key (organization_id, payment_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  -- Controlled NULL meaning: all-or-nothing native movement fields.
  if not exists (select 1 from pg_constraint where conname = 'customer_payments_account_fields') then
    alter table public.customer_payments add constraint customer_payments_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'supplier_payments_account_fields') then
    alter table public.supplier_payments add constraint supplier_payments_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_account_fields') then
    alter table public.expenses add constraint expenses_account_fields check (
      (payment_account_id is null and account_currency is null and account_amount is null and exchange_rate is null)
      or (payment_account_id is not null and account_currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')
          and account_amount > 0 and exchange_rate > 0));
  end if;
end $$;

create index if not exists customer_payments_account_idx
  on public.customer_payments (organization_id, payment_account_id, payment_date);
create index if not exists supplier_payments_account_idx
  on public.supplier_payments (organization_id, payment_account_id, payment_date);
create index if not exists expenses_account_idx
  on public.expenses (organization_id, payment_account_id, expense_date);

-- New postings may only use an enabled, unarchived account whose native
-- currency matches the recorded movement. Editing a historical row that
-- keeps its account is allowed even after archiving.
create or replace function public.validate_payment_account_posting()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_currency text;
  v_enabled boolean;
  v_archived timestamptz;
begin
  if new.payment_account_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.payment_account_id is not distinct from new.payment_account_id then
    return new;
  end if;
  select currency, is_enabled, archived_at into v_currency, v_enabled, v_archived
  from public.payment_accounts
  where id = new.payment_account_id and organization_id = new.organization_id;
  if not found then
    raise exception 'Payment account does not belong to this organization' using errcode = '23503';
  end if;
  if v_archived is not null or not v_enabled then
    raise exception 'Payment account is archived or disabled' using errcode = '22023';
  end if;
  if new.account_currency is distinct from v_currency then
    raise exception 'Account currency must match the payment account currency' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists customer_payments_account_guard on public.customer_payments;
create trigger customer_payments_account_guard
  before insert or update of payment_account_id, account_currency on public.customer_payments
  for each row execute function public.validate_payment_account_posting();
drop trigger if exists supplier_payments_account_guard on public.supplier_payments;
create trigger supplier_payments_account_guard
  before insert or update of payment_account_id, account_currency on public.supplier_payments
  for each row execute function public.validate_payment_account_posting();
drop trigger if exists expenses_account_guard on public.expenses;
create trigger expenses_account_guard
  before insert or update of payment_account_id, account_currency on public.expenses
  for each row execute function public.validate_payment_account_posting();

-- Internal transfers (approved default #3): cash <-> account and
-- account <-> account. NULL side = built-in Cash. Amount is the actual
-- native amount moved; exchange_rate records books conversion when the
-- transfer currency differs from books currency (never silent).
create table if not exists public.payment_account_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  from_account_id uuid,
  to_account_id uuid,
  amount numeric(16,3) not null check (amount > 0),
  currency text not null check (currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')),
  exchange_rate numeric(18,8) not null default 1 check (exchange_rate > 0),
  transfer_date date not null default current_date,
  notes text,
  request_key uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  check (from_account_id is not null or to_account_id is not null),
  check (from_account_id is distinct from to_account_id)
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transfers_from_account_fk') then
    alter table public.payment_account_transfers add constraint transfers_from_account_fk
      foreign key (organization_id, from_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transfers_to_account_fk') then
    alter table public.payment_account_transfers add constraint transfers_to_account_fk
      foreign key (organization_id, to_account_id)
      references public.payment_accounts (organization_id, id) on delete restrict;
  end if;
end $$;
create unique index if not exists payment_account_transfers_request_uidx
  on public.payment_account_transfers (organization_id, request_key)
  where request_key is not null;
create index if not exists payment_account_transfers_org_idx
  on public.payment_account_transfers (organization_id, transfer_date);
alter table public.payment_account_transfers enable row level security;
revoke all on public.payment_account_transfers from anon, authenticated;
