-- Return-cancel stock movement timestamp fix (live retest 31 Dec 2026).
-- Root cause: cancel_sales_return_inventory stamped the reversal
-- movement with the return ITEM's created_at (same instant as the
-- original return-in movement). The stock ledger orders by
-- created_at, id — so the -16 cancel row sorted BEFORE the +16
-- return row and the ledger showed balance -1 mid-sequence, even
-- though current_stock was correct. Reversal movements must carry
-- the time they actually happen: now().
-- Additive/idempotent: function replace only. Apply QA then production.
create or replace function public.cancel_sales_return_inventory()
returns trigger language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare v_changes jsonb;
begin
  if exists (select 1 from old_rows o join new_rows n on n.id = o.id
    where o.status = 'cancelled' and n.status is distinct from 'cancelled') then
    raise exception 'Cancelled sales returns cannot be reactivated' using errcode = '22023';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'organization_id', coalesce(i.organization_id, sr.organization_id),
    'product_id', i.product_id, 'reference_id', i.sales_return_id,
    'signed_quantity', case when i.condition = 'damaged' then 0 else -i.quantity end,
    'unit_mode', coalesce(i.unit_mode, 'main'),
    'batch_number', i.batch_number, 'expiry_date', i.expiry_date, 'created_at', pg_catalog.now()
  )), '[]'::jsonb)
  into v_changes
  from old_rows o
  join new_rows n on n.id = o.id
  join public.sales_return_items i on i.sales_return_id = n.id
  join public.sales_returns sr on sr.id = i.sales_return_id
  where o.status is distinct from 'cancelled' and n.status = 'cancelled';
  perform public.apply_sales_return_inventory_changes(v_changes);
  return null;
end $$;
revoke all on function public.cancel_sales_return_inventory() from public, anon, authenticated, service_role;
