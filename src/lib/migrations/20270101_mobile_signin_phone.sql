-- Mobile number + password sign-in (no OTP).
--
-- Sign-in resolves a profile by its registered mobile number server-side
-- (StaffOnboardingService.mobileLogin) and runs the same password check
-- as email/Profile-ID sign-in. Supabase's native phone provider is NOT
-- used: it would need an SMS provider configured in Auth settings and a
-- confirmed auth.users phone on every existing email/Google account.
-- Nothing in this migration touches auth.users or Auth settings.
--
-- profiles.phone already exists (production_phase5b) but holds raw typed
-- forms ("0300-1234567"). This adds the canonical E.164 form the login
-- lookup matches, backfills it, keeps it in sync with a trigger (so the
-- employee-invite copy and any other writer stay correct), and makes it
-- unique when the existing data allows.
--
-- Safe to run more than once. Apply to QA (tradeos-test) first, then
-- production, before/with the app deploy. The app also works before this
-- runs: the login lookup falls back to the raw phone forms, and signup
-- provisioning retries without phone_normalized.

alter table public.profiles
  add column if not exists phone_normalized text;

-- Canonicalization mirrors src/lib/auth/phone.ts: Pakistani local forms
-- fold to +92, other numbers must already be international (+...).
create or replace function public.normalize_mobile_number(raw text)
returns text
language plpgsql
immutable
as $$
declare
  trimmed text := btrim(coalesce(raw, ''));
  digits text;
  candidate text;
begin
  if trimmed = '' or trimmed !~ '^\+?[0-9\s\-()]+$' then
    return null;
  end if;
  digits := regexp_replace(trimmed, '\D', '', 'g');
  if digits = '' then
    return null;
  end if;
  if left(trimmed, 1) = '+' then
    candidate := '+' || digits;
  elsif left(digits, 2) = '00' then
    candidate := '+' || substr(digits, 3);
  elsif digits ~ '^03[0-9]{9}$' then
    candidate := '+92' || substr(digits, 2);
  elsif digits ~ '^3[0-9]{9}$' then
    candidate := '+92' || digits;
  elsif digits ~ '^923[0-9]{9}$' then
    candidate := '+' || digits;
  else
    return null;
  end if;
  if candidate !~ '^\+[1-9][0-9]{7,14}$' then
    return null;
  end if;
  -- A +92 number that is not a mobile can never sign in.
  if left(candidate, 3) = '+92' and candidate !~ '^\+923[0-9]{9}$' then
    return null;
  end if;
  return candidate;
end;
$$;

-- Backfill from the raw phone already on the profile.
update public.profiles
set phone_normalized = public.normalize_mobile_number(phone)
where phone is not null
  and phone_normalized is distinct from public.normalize_mobile_number(phone);

-- Keep phone_normalized in sync for every writer (employee invite copy,
-- profile update, signup provisioning, manual fixes).
create or replace function public.sync_profile_phone_normalized()
returns trigger
language plpgsql
as $$
begin
  new.phone_normalized := public.normalize_mobile_number(new.phone);
  return new;
end;
$$;

drop trigger if exists profiles_phone_normalized_sync on public.profiles;
create trigger profiles_phone_normalized_sync
  before insert or update of phone on public.profiles
  for each row execute function public.sync_profile_phone_normalized();

-- One mobile number = one sign-in account. If legacy duplicates exist,
-- skip the index with a notice instead of failing the migration: mobile
-- sign-in refuses an ambiguous number with the generic error until the
-- owner makes it unique, then this file can be re-run to add the index.
do $$
begin
  if exists (
    select 1
    from public.profiles
    where phone_normalized is not null
    group by phone_normalized
    having count(*) > 1
  ) then
    raise notice 'profiles.phone_normalized has duplicates; unique index skipped. Resolve duplicates and re-run this migration.';
  else
    create unique index if not exists profiles_phone_normalized_uidx
      on public.profiles (phone_normalized)
      where phone_normalized is not null;
  end if;
end;
$$;
