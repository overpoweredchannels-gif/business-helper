-- Books-currency conversion pause guard (2026-12-25, UMAIR approved
-- 24 Dec: sales/purchases pause during conversion, developer-assisted
-- recovery V1).
--
-- Problem: convert_organization_books_currency is one atomic
-- transaction and locks the organization row, but plain sale/purchase
-- inserts do not take that lock. A sale entered mid-conversion is
-- denominated in the OLD currency; if it lands after the converter
-- has updated sales_transactions it is never converted and sits in
-- the books at the old amount under the new currency label.
--
-- Fix: organizations.books_conversion_started_at is the pause flag.
--   NULL = no conversion running, entry flows normally.
--   set  = a conversion claimed the pause at that instant.
-- The convert route claims it in its own committed update BEFORE
-- calling the conversion RPC (a flag set inside the conversion
-- transaction would be invisible until commit — too late) and
-- releases it afterwards on success and failure alike. The claim is
-- a compare-and-set from NULL, so conversions cannot overlap.
--
-- This migration adds the column plus BEFORE INSERT triggers on the
-- sale/purchase entry tables (invoices, orders/drafts, returns) that
-- raise books.conversionInProgress while the flag is set. Triggers
-- are the authoritative layer: they cover direct client inserts and
-- the atomic RPCs alike. The API routes also check the flag and
-- answer a clean 409, and the UI shows a pause banner.
--
-- The converter itself only UPDATEs these tables, so the INSERT
-- triggers never block a conversion.
--
-- Recovery (developer-assisted V1): if the server dies mid-conversion
-- the flag stays set and entry stays paused — deliberately, never
-- auto-expired. After confirming from currency_conversion_events /
-- audit_logs whether the conversion committed, clear it with:
--   update public.organizations
--      set books_conversion_started_at = null
--    where id = '<organization-id>';
--
-- Additive and idempotent; safe to re-run. Run BEFORE deploying the
-- build that claims the flag: without this column the convert route
-- refuses to start a conversion (books.migrationMissing) rather
-- than convert unguarded. Sale/purchase entry itself is unaffected
-- before the migration (no column, no triggers, no pause).

begin;

alter table public.organizations
  add column if not exists books_conversion_started_at timestamptz;

create or replace function public.guard_books_conversion_pause()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if exists (
    select 1
      from public.organizations
     where id = new.organization_id
       and books_conversion_started_at is not null
  ) then
    raise exception 'books.conversionInProgress: Sales and purchases are paused while the business currency is being converted. Please wait a moment and try again.'
      using errcode = '55000';
  end if;
  return new;
end;
$function$;

-- Core entry tables must exist; orders/returns are guarded when
-- present so a database without them still migrates cleanly.
do $$
declare
  t text;
begin
  foreach t in array array[
    'sales_transactions',
    'purchase_transactions',
    'sales_orders',
    'purchase_orders',
    'sales_returns',
    'purchase_returns'
  ]
  loop
    if to_regclass('public.' || t) is null then
      if t in ('sales_transactions', 'purchase_transactions') then
        raise exception 'books conversion pause: core table % is missing', t;
      end if;
      raise notice 'books conversion pause: table % absent, trigger skipped', t;
      continue;
    end if;
    execute format('drop trigger if exists guard_books_conversion_pause on public.%I', t);
    execute format(
      'create trigger guard_books_conversion_pause
         before insert on public.%I
         for each row execute function public.guard_books_conversion_pause()',
      t
    );
  end loop;
end;
$$;

-- Verification: column present, trigger on both core tables.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'organizations'
       and column_name = 'books_conversion_started_at'
  ) then
    raise exception 'books conversion pause: flag column missing after migration';
  end if;
  if (
    select count(*) from pg_trigger
     where tgname = 'guard_books_conversion_pause'
       and tgrelid in (
         'public.sales_transactions'::regclass,
         'public.purchase_transactions'::regclass
       )
       and not tgisinternal
  ) <> 2 then
    raise exception 'books conversion pause: core triggers missing after migration';
  end if;
end;
$$;

commit;
