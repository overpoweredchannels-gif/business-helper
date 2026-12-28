-- Requires the purchase-return idempotency, stock and cancellation migrations
-- and 20261226_employee_action_route_cutover.sql. No pilot is activated here.
begin;

create function public.post_employee_purchase_return(p_request uuid,p_supplier uuid,p_invoice uuid,
  p_date date,p_reason text,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_result public.purchase_returns%rowtype;
  v_fingerprint text;
  v_number text;
begin
  select organization_id into v_org from public.profiles where id=v_actor and is_active is distinct from false;
  if v_org is null or not public.employee_direct_action_cutover(v_org)
     or not public.employee_direct_action_allowed(v_org,'purchases.return') then
    raise exception 'Purchase return access required' using errcode='42501';
  end if;
  if p_supplier is null or jsonb_typeof(p_lines) is distinct from 'array' or length(btrim(p_reason))>500 then
    raise exception 'Check the supplier, reason and return items' using errcode='22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'A return must contain between 1 and 500 items' using errcode='22023';
  end if;
  v_fingerprint := md5(jsonb_build_array(p_supplier,p_invoice,p_date,nullif(btrim(p_reason),''),p_lines)::text);
  if p_request is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_request::text,0));
    select * into v_result from public.purchase_returns where organization_id=v_org and request_key=p_request;
    if found then
      if v_result.created_by_profile_id is distinct from v_actor then
        raise exception 'Request key belongs to another actor' using errcode='42501';
      end if;
      if v_result.request_fingerprint is distinct from v_fingerprint then
        raise exception 'Request key was already used for different return contents' using errcode='22023';
      end if;
      return jsonb_build_object('ok',true,'returnId',v_result.id,'returnNumber',v_result.return_number,'replayed',true);
    end if;
  end if;

  if not exists(select 1 from public.suppliers where id=p_supplier and organization_id=v_org) then
    raise exception 'Supplier is unavailable' using errcode='22023';
  end if;
  if p_invoice is not null then
    perform 1 from public.purchase_transactions
    where id=p_invoice and organization_id=v_org and supplier_id=p_supplier and status='confirmed' for update;
    if not found then raise exception 'Purchase is unavailable for this supplier' using errcode='22023'; end if;
  end if;

  perform 1 from public.products p where p.organization_id=v_org
    and p.id in (select l.product_id from jsonb_to_recordset(p_lines) l(product_id uuid))
    order by p.id for update;
  if exists(select 1 from jsonb_to_recordset(p_lines) l(product_id uuid, quantity numeric, unit_price numeric, unit_mode text, batch_number text, expiry_date date)
    left join public.products p on p.id=l.product_id and p.organization_id=v_org
    where p.id is null or l.quantity is null or l.quantity<=0 or l.quantity::text in ('NaN','Infinity','-Infinity')
      or l.quantity<>round(l.quantity,2) or coalesce(l.unit_mode,'main') not in ('main','subunit')
      or l.expiry_date<coalesce(p_date,current_date)
      or (l.unit_mode='subunit' and coalesce(p.units_per_pack,0)<=0) or length(btrim(l.batch_number))>100
      or (l.unit_price is not null and (l.unit_price<0 or l.unit_price::text in ('NaN','Infinity','-Infinity')))) then
    raise exception 'A purchase return item is invalid' using errcode='22023';
  end if;

  if exists (
    with requested as (
      select l.product_id,sum(l.quantity * case when l.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from jsonb_to_recordset(p_lines) l(product_id uuid,quantity numeric,unit_mode text)
        join public.products p on p.id=l.product_id group by l.product_id
    ), bought as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.purchase_items i join public.products p on p.id=i.product_id
      where i.purchase_transaction_id=p_invoice and i.organization_id=v_org group by i.product_id
    ), returned as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.purchase_return_items i join public.purchase_returns r on r.id=i.purchase_return_id
        join public.products p on p.id=i.product_id
      where r.purchase_transaction_id=p_invoice and r.organization_id=v_org and r.status='confirmed' group by i.product_id
    )
    select 1 from requested q join public.products p on p.id=q.product_id
      left join bought b using(product_id) left join returned r using(product_id)
    where q.qty>coalesce(p.current_stock,0)*greatest(coalesce(p.units_per_pack,0),1)
      or (p_invoice is not null and q.qty>coalesce(b.qty,0)-coalesce(r.qty,0))
  ) then raise exception 'Return quantity exceeds stock or the remaining purchase quantity' using errcode='22023'; end if;

  v_number := public.next_invoice_number(v_org,'purchase_return')::text;
  v_number := 'PRN-' || lpad(v_number,greatest(6,length(v_number)),'0');
  insert into public.purchase_returns(organization_id,return_number,supplier_id,purchase_transaction_id,
    return_date,reason,status,created_by_profile_id,request_key,request_fingerprint)
  values(v_org,v_number,p_supplier,p_invoice,p_date,nullif(btrim(p_reason),''),'confirmed',v_actor,p_request,v_fingerprint)
  returning * into v_result;
  insert into public.purchase_return_items(purchase_return_id,organization_id,product_id,quantity,
    unit_price,unit_mode,batch_number,expiry_date)
  select v_result.id,v_org,l.product_id,l.quantity,l.unit_price,coalesce(l.unit_mode,'main'),l.batch_number,l.expiry_date
  from jsonb_to_recordset(p_lines) l(product_id uuid,quantity numeric,unit_price numeric,unit_mode text,batch_number text,expiry_date date);
  return jsonb_build_object('ok',true,'returnId',v_result.id,'returnNumber',v_result.return_number);
end;
$$;
revoke all on function public.post_employee_purchase_return(uuid,uuid,uuid,date,text,jsonb) from public,anon;
grant execute on function public.post_employee_purchase_return(uuid,uuid,uuid,date,text,jsonb) to authenticated;

-- The legacy implementation still owns stock reversal. Change the check at
-- its operation boundary without installing a stale copy of that reversal.
do $migration$
declare v_before text; v_after text;
begin
  v_before:=pg_get_functiondef('public.cancel_purchase_return_atomic(uuid)'::regprocedure);
  v_after:=replace(v_before,$old$if v_org is null or not public.purchases_create_allowed(v_org) then$old$,
    $new$if v_org is null or not (case when public.employee_direct_action_cutover(v_org)
      then public.employee_direct_action_allowed(v_org,'purchases.return')
      else public.purchases_create_allowed(v_org) end) then$new$);
  if v_after=v_before then raise exception 'Unrecognized purchase return cancellation guard'; end if;
  execute v_after;

  v_before:=pg_get_functiondef('public.get_purchase_return_request_status(text)'::regprocedure);
  v_after:=replace(v_before,$old$  select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) into v_items$old$,
    $new$  if public.employee_direct_action_cutover(v_org) and not public.employee_direct_action_allowed(v_org,'purchases.return') then
    return jsonb_build_object('status','unknown');
  end if;
  select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) into v_items$new$);
  if v_after=v_before then raise exception 'Unrecognized purchase return status response'; end if;
  execute v_after;
end;
$migration$;

do $policies$
declare v_table text; v_action text; v_read text; v_write text;
begin
  for v_table,v_action in select * from (values
    ('purchase_returns','purchases.return'),('purchase_return_items','purchases.return'),
    ('purchase_transactions','purchases.view'),('purchase_items','purchases.view')
  ) t(table_name,action_id) loop
    v_read := format('(not public.employee_direct_action_cutover(organization_id) or public.employee_direct_action_allowed(organization_id,%L))',v_action);
    v_write := 'not public.employee_direct_action_cutover(organization_id)';
    execute format('create policy wizard_purchase_read on public.%I as restrictive for select to authenticated using (%s)',v_table,v_read);
    execute format('create policy wizard_purchase_insert on public.%I as restrictive for insert to authenticated with check (%s)',v_table,v_write);
    execute format('create policy wizard_purchase_update on public.%I as restrictive for update to authenticated using (%s) with check (%s)',v_table,v_write,v_write);
    execute format('create policy wizard_purchase_delete on public.%I as restrictive for delete to authenticated using (%s)',v_table,v_write);
  end loop;
end;
$policies$;
commit;
