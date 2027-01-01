-- 20270103_sales_return_cancel_fifo_unrestore.sql
--
-- Cancelling a confirmed sales return must undo the FIFO batch
-- restoration performed by restore_sale_batch_on_return (which
-- increments inventory_batch_allocations.quantity_restored,
-- earliest allocation first, for 'sellable' return items only).
-- Without this, a cancelled return left quantity_restored inflated,
-- overstating batch remaining quantity.
--
-- This trigger mirrors the restore: sellable items only (damaged
-- items were never restored), decrementing quantity_restored on the
-- earliest allocations first so restored quantity stays concentrated
-- on the earliest (FIFO) allocations. Idempotent; safe to re-run.
-- Apply QA (tradeos-test) first, verify, then prod (trade os).

begin;

create or replace function public.unrestore_sale_batch_on_return_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item record;
  alloc record;
  remaining numeric;
  take_qty numeric;
begin
  if new.sales_transaction_id is null then
    return new;
  end if;

  for item in
    select product_id, quantity
    from public.sales_return_items
    where sales_return_id = new.id
      and condition = 'sellable'
    order by id
  loop
    remaining := item.quantity;

    for alloc in
      select id, quantity_restored
      from public.inventory_batch_allocations
      where organization_id = new.organization_id
        and sales_transaction_id = new.sales_transaction_id
        and product_id = item.product_id
        and quantity_restored > 0
      order by created_at asc, id asc
      for update
    loop
      exit when remaining <= 0;
      take_qty := least(remaining, alloc.quantity_restored);
      update public.inventory_batch_allocations
      set quantity_restored = quantity_restored - take_qty
      where id = alloc.id;
      remaining := remaining - take_qty;
    end loop;
  end loop;

  return new;
end;
$$;

revoke all on function public.unrestore_sale_batch_on_return_cancel()
  from public, anon, authenticated, service_role;

drop trigger if exists sales_returns_cancel_fifo_unrestore
  on public.sales_returns;

create trigger sales_returns_cancel_fifo_unrestore
  after update of status on public.sales_returns
  for each row
  when (old.status = 'confirmed' and new.status = 'cancelled')
  execute function public.unrestore_sale_batch_on_return_cancel();

alter table public.inventory_batch_allocations
  enable row level security;

drop policy if exists batch_allocations_org_read
  on public.inventory_batch_allocations;

create policy batch_allocations_org_read
  on public.inventory_batch_allocations
  for select
  to authenticated
  using (organization_id = public.current_org_id());

commit;
