-- Cancelling a sales return must un-restore FIFO batch allocations:
-- the return insert restored quantity_restored, so cancel reverses it
-- (damaged lines never restored, so they are skipped here too).
create or replace function public.unrestore_sale_batch_on_return_cancel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_item record; v_left numeric; v_alloc record; v_take numeric;
begin
  if coalesce(old.status,'') = 'cancelled' or coalesce(new.status,'') <> 'cancelled' then
    return new;
  end if;
  for v_item in select * from public.sales_return_items
    where sales_return_id = new.id and coalesce(condition,'sellable') <> 'damaged'
  loop
    v_left := coalesce(v_item.quantity,0);
    for v_alloc in select * from public.inventory_batch_allocations
      where sales_transaction_id = new.sales_transaction_id
        and product_id = v_item.product_id and quantity_restored > 0
      order by created_at desc
    loop
      exit when v_left <= 0;
      v_take := least(v_alloc.quantity_restored, v_left);
      update public.inventory_batch_allocations
        set quantity_restored = quantity_restored - v_take where id = v_alloc.id;
      v_left := v_left - v_take;
    end loop;
  end loop;
  return new;
end $$;
revoke all on function public.unrestore_sale_batch_on_return_cancel() from public, anon, authenticated, service_role;
drop trigger if exists sales_returns_cancel_fifo_unrestore on public.sales_returns;
create trigger sales_returns_cancel_fifo_unrestore
  after update of status on public.sales_returns
  for each row execute function public.unrestore_sale_batch_on_return_cancel();
-- Owner/employee read of own-org allocations for FIFO COGS display.
drop policy if exists batch_allocations_org_read on public.inventory_batch_allocations;
create policy batch_allocations_org_read on public.inventory_batch_allocations
  for select to authenticated
  using (organization_id = public.current_user_organization_id());
