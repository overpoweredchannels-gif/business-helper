-- Business Settings Slice 06A — Payment Accounts (account management only).
-- Additive only. Run QA (tradeos-test) first, verify, then production.
-- Codex review R01–R12 (23 Dec 2026). Posting is 06B+ and will add a
-- nullable payment_account_id beside payment_method on the actual
-- payment/settlement records; nothing here touches existing money tables.
-- R10: opening_balance + currency are native denomination (Preserve) —
-- books-currency conversion must NEVER update this table; a PKR account
-- stays PKR when books switch. Identifiers are Exclude.
-- R11: desktop Electron backup is the local Tier-1 SQLite DB (enumerated
-- local_* tables); payment_accounts is cloud-only and not in that DB, so
-- no backup manifest change — adding it to REQUIRED_BACKUP_TABLES would
-- refuse every existing backup. Web backup (Slice 09) must include it.
create table if not exists public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- 'cash' reserved in the model (R05); API/UI never create cash accounts,
  -- cash stays the built-in drawer mechanism with no duplicate ledger.
  account_type text not null check (account_type in ('cash','bank','easypaisa','jazzcash','other')),
  display_name text not null,
  account_title text,
  provider_name text,
  account_number text,
  iban text,
  wallet_number text,
  currency text not null default 'PKR'
    check (currency in ('PKR','EUR','USD','GBP','AED','SAR','JPY','KWD')),
  opening_balance numeric(16,3) not null default 0,
  opening_balance_as_of date not null default current_date,
  is_enabled boolean not null default true,
  archived_at timestamptz,
  include_in_payment_messages boolean not null default true,
  display_order integer not null default 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- R12: tenant-aware FK target for 06B posting references.
  unique (organization_id, id)
);
create index if not exists payment_accounts_org_idx
  on public.payment_accounts (organization_id, is_enabled, display_order);
-- Service-role API only (server authorization in the route, R02);
-- no direct anon/authenticated client access.
alter table public.payment_accounts enable row level security;
revoke all on public.payment_accounts from anon, authenticated;
