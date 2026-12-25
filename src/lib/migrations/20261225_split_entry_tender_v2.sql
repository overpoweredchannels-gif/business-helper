-- OP final retest fix: idempotent + 1-cent rounding tolerance.
-- Split sale/purchase entry (Umair 25 Dec): one invoice settled across
-- saved accounts. Rows: [{amount, paymentAccountId, accountCurrency,
-- accountAmount, exchangeRate, method}] books amounts sum to total.
create or replace function public.split_sale_tender(p_sale_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_org uuid; v_customer uuid; v_total numeric; v_date date; v_sum numeric; r jsonb; v_pid uuid;
begin
  select organization_id into v_org from public.profiles where id=v_actor and is_active is distinct from false;
  select customer_id,total_amount,sale_date into v_customer,v_total,v_date from public.sales_transactions
   where id=p_sale_id and organization_id=v_org and payment_type in ('cash','card') for update;
  if not found then raise exception 'Sale unavailable for split tender' using errcode='22023'; end if;
  select coalesce(sum((x->>'amount')::numeric),0) into v_sum from jsonb_array_elements(p_rows) x;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)<2 or abs(v_sum-v_total)>0.01 then
    raise exception 'Split lines must total the sale amount' using errcode='22023'; end if;
  if exists (select 1 from public.customer_payments cp join public.customer_payment_allocations a on a.customer_payment_id=cp.id where a.sales_transaction_id=p_sale_id and cp.notes='Split sale tender' and cp.voided_at is null) then return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows),'replayed',true); end if;
  -- remove single tender payment(s) allocated to this sale
  delete from public.customer_payment_allocations a using public.customer_payments cp
   where a.customer_payment_id=cp.id and a.sales_transaction_id=p_sale_id and a.organization_id=v_org
     and cp.amount=v_total and cp.voided_at is null;
  delete from public.customer_payments cp where cp.organization_id=v_org and cp.customer_id=v_customer
    and cp.amount=v_total and cp.voided_at is null
    and not exists (select 1 from public.customer_payment_allocations a where a.customer_payment_id=cp.id)
    and cp.created_at > now() - interval '1 day';
  for r in select value from jsonb_array_elements(p_rows) loop
    insert into public.customer_payments(organization_id,customer_id,amount,payment_date,payment_method,notes,created_by_profile_id,payment_account_id,account_currency,account_amount,exchange_rate)
    values(v_org,v_customer,(r->>'amount')::numeric,v_date,coalesce(r->>'method','cash'),'Split sale tender',v_actor,
      nullif(r->>'paymentAccountId','')::uuid,nullif(r->>'accountCurrency',''),nullif(r->>'accountAmount','')::numeric,nullif(r->>'exchangeRate','')::numeric)
    returning id into v_pid;
    insert into public.customer_payment_allocations(organization_id,customer_payment_id,sales_transaction_id,amount)
    values(v_org,v_pid,p_sale_id,(r->>'amount')::numeric);
  end loop;
  update public.sales_transactions set payment_account_id=null,account_currency=null,account_amount=null,exchange_rate=null where id=p_sale_id;
  return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows));
end $$;
revoke all on function public.split_sale_tender(uuid,jsonb) from public,anon;
grant execute on function public.split_sale_tender(uuid,jsonb) to authenticated;

create or replace function public.split_purchase_tender(p_purchase_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_org uuid; v_supplier uuid; v_total numeric; v_date date; v_sum numeric; r jsonb; v_pid uuid;
begin
  select organization_id into v_org from public.profiles where id=v_actor and is_active is distinct from false;
  select supplier_id,total_amount,purchase_date into v_supplier,v_total,v_date from public.purchase_transactions
   where id=p_purchase_id and organization_id=v_org and payment_type='cash' for update;
  if not found then raise exception 'Purchase unavailable for split tender' using errcode='22023'; end if;
  if v_total is null or v_total<=0 then
    select coalesce(sum(quantity*purchase_price),0) into v_total from public.purchase_items where purchase_transaction_id=p_purchase_id and organization_id=v_org;
  end if;
  select coalesce(sum((x->>'amount')::numeric),0) into v_sum from jsonb_array_elements(p_rows) x;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)<2 or abs(v_sum-v_total)>0.01 then
    raise exception 'Split lines must total the purchase amount' using errcode='22023'; end if;
  if exists (select 1 from public.supplier_payments sp join public.supplier_payment_allocations a on a.supplier_payment_id=sp.id where a.purchase_transaction_id=p_purchase_id and sp.notes='Split purchase tender' and sp.voided_at is null) then return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows),'replayed',true); end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    insert into public.supplier_payments(organization_id,supplier_id,amount,payment_date,payment_method,notes,created_by_profile_id,payment_account_id,account_currency,account_amount,exchange_rate)
    values(v_org,v_supplier,(r->>'amount')::numeric,v_date,coalesce(r->>'method','cash'),'Split purchase tender',v_actor,
      nullif(r->>'paymentAccountId','')::uuid,nullif(r->>'accountCurrency',''),nullif(r->>'accountAmount','')::numeric,nullif(r->>'exchangeRate','')::numeric)
    returning id into v_pid;
    insert into public.supplier_payment_allocations(organization_id,supplier_payment_id,purchase_transaction_id,amount)
    values(v_org,v_pid,p_purchase_id,(r->>'amount')::numeric);
  end loop;
  -- header no longer counts in ledger; supplier payment rows do
  update public.purchase_transactions set payment_account_id=null,account_currency=null,account_amount=null,exchange_rate=null where id=p_purchase_id;
  return jsonb_build_object('ok',true,'rows',jsonb_array_length(p_rows));
end $$;
revoke all on function public.split_purchase_tender(uuid,jsonb) from public,anon;
grant execute on function public.split_purchase_tender(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
