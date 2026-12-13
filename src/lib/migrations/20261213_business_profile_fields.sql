-- Business Settings Slice 03 — Business Profile fields (13 Dec 2026).
-- Additive only: new nullable profile columns on organizations + a public
-- logo bucket. Writes go through the owner-only server routes
-- (PATCH /api/identity/organization/settings-page,
--  POST /api/identity/organization/profile-logo) using the service role,
-- so no authenticated write policy is granted on storage.objects; the
-- bucket is public-read so receipts/invoices can render the logo without
-- a signed URL. Existing organizations RLS is unchanged.
--
-- Apply on QA (tradeos-test) first, verify, then production BEFORE the
-- Slice 03 code merges/deploys. The app tolerates the columns being
-- absent (extras load separately and stay disabled), but profile extras
-- only save once this has run.
begin;

alter table public.organizations
  add column if not exists logo_url text,
  add column if not exists whatsapp_number text,
  add column if not exists email text,
  add column if not exists google_maps_url text,
  add column if not exists latitude numeric(10, 7),
  add column if not exists longitude numeric(10, 7),
  add column if not exists ntn text,
  add column if not exists strn text;

alter table public.organizations
  drop constraint if exists organizations_latitude_range,
  add constraint organizations_latitude_range
    check (latitude is null or (latitude >= -90 and latitude <= 90)),
  drop constraint if exists organizations_longitude_range,
  add constraint organizations_longitude_range
    check (longitude is null or (longitude >= -180 and longitude <= 180));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-logos',
  'business-logos',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read of logo objects only. No insert/update/delete policy for
-- anon/authenticated: uploads/deletes are service-role only via the
-- owner-checked profile-logo route.
drop policy if exists business_logos_public_read on storage.objects;
create policy business_logos_public_read
  on storage.objects for select
  to public
  using (bucket_id = 'business-logos');

notify pgrst, 'reload schema';
commit;

-- Rollback (run manually only if Slice 03 is abandoned; loses saved
-- profile extras and logo files):
-- begin;
-- drop policy if exists business_logos_public_read on storage.objects;
-- delete from storage.objects where bucket_id = 'business-logos';
-- delete from storage.buckets where id = 'business-logos';
-- alter table public.organizations
--   drop constraint if exists organizations_latitude_range,
--   drop constraint if exists organizations_longitude_range,
--   drop column if exists logo_url,
--   drop column if exists whatsapp_number,
--   drop column if exists email,
--   drop column if exists google_maps_url,
--   drop column if exists latitude,
--   drop column if exists longitude,
--   drop column if exists ntn,
--   drop column if exists strn;
-- notify pgrst, 'reload schema';
-- commit;
