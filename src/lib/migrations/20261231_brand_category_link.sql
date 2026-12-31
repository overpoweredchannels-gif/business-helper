-- Brand belongs to a category (Umair store setup, 2026-12-31):
-- Category -> its brands -> products. Additive + idempotent.
alter table public.brands add column if not exists category_id uuid references public.categories(id) on delete set null;
create index if not exists brands_category_idx on public.brands (category_id);
-- Backfill only unambiguous brands (products in exactly one category).
update public.brands b set category_id = x.category_id
from (select brand_id, min(category_id::text)::uuid as category_id
      from public.products where brand_id is not null and category_id is not null
      group by brand_id having count(distinct category_id) = 1) x
where b.id = x.brand_id and b.category_id is null;
