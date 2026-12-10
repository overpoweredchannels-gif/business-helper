begin;
alter table public.purchase_orders add column if not exists request_key text,
  add column if not exists request_fingerprint text;
create unique index if not exists purchase_orders_request_key_unique
  on public.purchase_orders(organization_id, request_key) where request_key is not null;

create or replace function public.create_purchase_order_atomic(
  p_organization_id uuid, p_actor_profile_id uuid, p_input jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  po public.purchase_orders%rowtype;
  line jsonb;
  request text := nullif(trim(p_input->>'request_key'), '');
  fingerprint text := md5((p_input - 'request_key')::text);
  order_day date := nullif(p_input->>'order_date','')::date;
  expected_day date := nullif(p_input->>'expected_date','')::date;
  sequence_number text;
begin
  perform 1 from public.profiles where id = p_actor_profile_id and organization_id = p_organization_id
    and is_active is distinct from false for share;
  if not found then raise exception 'Active membership required' using errcode='42501'; end if;
  if request is null then raise exception 'Request key required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || request, 0));
  select * into po from public.purchase_orders where organization_id=p_organization_id and request_key=request;
  if found then
    if po.created_by_profile_id is distinct from p_actor_profile_id or po.request_fingerprint is distinct from fingerprint then
      raise exception 'Request key conflict' using errcode='PT409';
    end if;
  else
    if jsonb_typeof(p_input->'lines') is distinct from 'array' or jsonb_array_length(p_input->'lines')=0
      or length(trim(p_input->>'notes'))>500 or expected_day < order_day then raise exception 'Invalid order'; end if;
    perform 1 from public.suppliers where id=(p_input->>'supplier_id')::uuid and organization_id=p_organization_id for share;
    if not found then raise exception 'Supplier not found' using errcode='PT404'; end if;
    sequence_number := public.next_invoice_number(p_organization_id,'purchase_order')::text;
    insert into public.purchase_orders(organization_id,po_number,supplier_id,order_date,expected_date,notes,status,
      created_by_profile_id,request_key,request_fingerprint)
    values(p_organization_id,'PO-' || lpad(sequence_number,greatest(6,length(sequence_number)),'0'),
      (p_input->>'supplier_id')::uuid,order_day,expected_day,nullif(trim(p_input->>'notes'),''),'ordered',
      p_actor_profile_id,request,fingerprint) returning * into po;
    for line in select value from jsonb_array_elements(p_input->'lines') loop
      perform 1 from public.products where id=(line->>'product_id')::integer and organization_id=p_organization_id for share;
      if not found then raise exception 'Product not found'; end if;
      if length(trim(line->>'batch_number'))>100 or nullif(line->>'expiry_date','')::date < coalesce(order_day,(now() at time zone 'UTC')::date)
        then raise exception 'Invalid batch or expiry'; end if;
      insert into public.purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_price,unit_mode,batch_number,expiry_date)
      values(po.id,(line->>'product_id')::integer,(line->>'quantity')::numeric,nullif(line->>'unit_price','')::numeric,
        coalesce(line->>'unit_mode','main'),nullif(trim(line->>'batch_number'),''),nullif(line->>'expiry_date','')::date);
    end loop;
    insert into public.audit_logs(organization_id,actor_profile_id,action,entity_type,entity_id,entity_label,description,new_values)
      values(p_organization_id,p_actor_profile_id,'created','purchase_order',po.id,po.po_number,'Created purchase order',
        jsonb_build_object('supplier_id',po.supplier_id,'po_number',po.po_number,'line_count',jsonb_array_length(p_input->'lines')));
  end if;
  return (select jsonb_build_object('order',to_jsonb(po)-'request_fingerprint','lines',jsonb_agg(to_jsonb(i) order by i.id),
    'total_amount',coalesce(sum(i.quantity_ordered*i.unit_price),0)) from public.purchase_order_items i where i.purchase_order_id=po.id);
end; $$;

create or replace function public.cancel_purchase_order_atomic(p_organization_id uuid,p_actor_profile_id uuid,p_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare po public.purchase_orders%rowtype;
begin
  perform 1 from public.profiles where id=p_actor_profile_id and organization_id=p_organization_id
    and is_active is distinct from false for share;
  if not found then raise exception 'Active membership required' using errcode='42501'; end if;
  select * into po from public.purchase_orders where id=p_id and organization_id=p_organization_id for update;
  if not found then raise exception 'Order not found' using errcode='PT404'; end if;
  if po.status='cancelled' then return jsonb_build_object('status','cancelled','unchanged',true); end if;
  if po.status not in ('ordered','partial') then raise exception 'Order cannot be cancelled' using errcode='PT409'; end if;
  update public.purchase_orders set status='cancelled',updated_at=now() where id=po.id;
  insert into public.audit_logs(organization_id,actor_profile_id,action,entity_type,entity_id,entity_label,description,old_values,new_values)
    values(p_organization_id,p_actor_profile_id,'updated','purchase_order',po.id,po.po_number,'Cancelled purchase order',
      jsonb_build_object('status',po.status),jsonb_build_object('status','cancelled'));
  return jsonb_build_object('status','cancelled','unchanged',false);
end; $$;

revoke all on function public.create_purchase_order_atomic(uuid,uuid,jsonb), public.cancel_purchase_order_atomic(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_purchase_order_atomic(uuid,uuid,jsonb), public.cancel_purchase_order_atomic(uuid,uuid,uuid) to service_role;
commit;
