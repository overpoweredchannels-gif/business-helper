-- Requires 20261226_employee_action_route_cutover.sql and the atomic purchase writer.
-- Run after Business Settings migrations 2–4. This file uses 06B expense
-- columns and 06E purchase columns without calling 06C/06D RPCs.
-- Install with all organizations outside the pilot.
begin;

create table public.employee_create_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null,
  action_id text not null check (action_id in (
    'purchases.create','customers.create','suppliers.create','territories.create','routes.create','products.create','expenses.create'
  )),
  request_key text not null check (length(request_key) between 1 and 150),
  input jsonb not null check (jsonb_typeof(input)='object'),
  posting_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  result jsonb,
  created_at timestamptz not null default now(),
  unique (organization_id,action_id,request_key)
);
alter table public.employee_create_requests enable row level security;
revoke all on public.employee_create_requests from public,anon,authenticated,service_role;

alter table public.purchase_transactions add column split_tender jsonb;

create function public.write_employee_purchase(p_org uuid,p_actor uuid,p_input jsonb,p_snapshot jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_result jsonb;
  v_posting jsonb;
  v_parts jsonb;
  v_part jsonb;
  v_payment uuid;
  v_purchase uuid;
  v_supplier uuid;
begin
  if p_input?'payment_parts' and nullif(p_input->>'request_key','') is null then
    raise exception 'A request key is required for multiple payments' using errcode='22023';
  end if;
  v_result:=public.create_purchase_atomic(p_org,p_actor,p_input);
  if v_result->>'replayed'='true' then return v_result; end if;
  v_posting:=public.employee_named_posting(p_org,coalesce(p_snapshot,p_input)-'payment_parts',
    coalesce(p_input->>'payment_type','cash')='cash' and (v_result#>>'{transaction,total_amount}')::numeric>0,p_snapshot is not null);
  if p_input?'payment_parts' then
    if v_posting<>'{}' or coalesce(p_input->>'payment_type','cash')<>'cash' then
      raise exception 'Multiple payments require a paid purchase without a single account' using errcode='22023';
    end if;
    v_parts:=public.invoice_payment_parts(p_org,coalesce(p_snapshot,p_input)->'payment_parts',p_snapshot is not null);
    perform public.assert_invoice_payment_total(v_parts,(v_result#>>'{transaction,total_amount}')::numeric);
    v_purchase:=(v_result#>>'{transaction,id}')::uuid;
    v_supplier:=(p_input->>'supplier_id')::uuid;
    for v_part in select value from jsonb_array_elements(v_parts) loop
      insert into public.supplier_payments(organization_id,supplier_id,amount,payment_date,payment_method,notes,
        created_by_profile_id,payment_account_id,account_currency,account_amount,exchange_rate)
      values(p_org,v_supplier,(v_part->>'amount')::numeric,(v_result#>>'{transaction,purchase_date}')::date,
        case when v_part->>'payment_account_id' is null then 'cash' else 'bank' end,'Split purchase tender',p_actor,
        (v_part->>'payment_account_id')::uuid,v_part->>'account_currency',
        (v_part->>'account_amount')::numeric,(v_part->>'exchange_rate')::numeric) returning id into v_payment;
      insert into public.supplier_payment_allocations(organization_id,supplier_payment_id,purchase_transaction_id,amount)
      values(p_org,v_payment,v_purchase,(v_part->>'amount')::numeric);
    end loop;
    update public.purchase_transactions set split_tender=v_parts where organization_id=p_org and id=v_purchase;
    v_result:=jsonb_set(v_result,'{transaction,split_tender}',v_parts);
  elsif v_posting<>'{}'::jsonb then
    update public.purchase_transactions set payment_account_id=(v_posting->>'payment_account_id')::uuid,
      account_currency=v_posting->>'account_currency', account_amount=(v_posting->>'account_amount')::numeric,
      exchange_rate=(v_posting->>'exchange_rate')::numeric
      where organization_id=p_org and id=(v_result#>>'{transaction,id}')::uuid;
    if not found then raise exception 'Purchase posting record is missing'; end if;
    v_result:=jsonb_set(v_result,'{transaction}',(v_result->'transaction')||v_posting);
  end if;
  return v_result;
end;
$$;
revoke all on function public.write_employee_purchase(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

create function public.create_purchase_with_parts(p_organization_id uuid,p_actor_profile_id uuid,p_input jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.write_employee_purchase(p_organization_id,p_actor_profile_id,p_input)
$$;
revoke all on function public.create_purchase_with_parts(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.create_purchase_with_parts(uuid,uuid,jsonb) to service_role;

-- Retire both versions of the unsafe second-write API without modifying
-- previously posted records. Roll this out with the new clients.
do $$
begin
  if to_regprocedure('public.split_sale_tender(uuid,jsonb)') is not null then
    execute 'revoke all on function public.split_sale_tender(uuid,jsonb) from public,anon,authenticated,service_role';
  end if;
  if to_regprocedure('public.split_purchase_tender(uuid,jsonb)') is not null then
    execute 'revoke all on function public.split_purchase_tender(uuid,jsonb) from public,anon,authenticated,service_role';
  end if;
end
$$;

-- Only API handlers with validated payloads can submit. The original actor
-- remains the creator on approved purchases and the review is audited separately.
create function public.submit_employee_create_request(
  p_org uuid,p_actor uuid,p_action text,p_key text,p_input jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_request public.employee_create_requests%rowtype;
  v_settings jsonb;
  v_old_purchase boolean;
  v_posting jsonb:='{}'::jsonb;
begin
  if not exists(select 1 from public.employee_action_cutover_orgs where organization_id=p_org) then
    raise exception 'Employee action pilot is unavailable' using errcode='42501';
  end if;
  if p_action not in ('purchases.create','customers.create','suppliers.create','territories.create','routes.create','products.create','expenses.create')
    or p_key is null or length(p_key) not between 1 and 150 or jsonb_typeof(p_input) is distinct from 'object' then
    raise exception 'Invalid approval request' using errcode='22023';
  end if;
  select g.settings into v_settings from public.employees e
    join public.profiles p on p.id=e.profile_id and p.organization_id=e.organization_id
    join public.employee_action_grants g on g.organization_id=e.organization_id and g.employee_id=e.id and g.action_id=p_action
    where e.organization_id=p_org and e.profile_id=p_actor and e.status='active' and e.is_active is distinct from false
    and p.is_active is distinct from false and p.role<>'owner'
    and 1=(select count(*) from public.employees x where x.organization_id=p_org and x.profile_id=p_actor);
  if jsonb_typeof(v_settings->'auto_approve') is distinct from 'boolean' or v_settings-'auto_approve'<>'{}'::jsonb then
    raise exception 'Create access required' using errcode='42501';
  end if;

  -- Match the atomic purchase writer's lock. A request cannot be queued after
  -- it has posted, or posted by a retry after it has entered review.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':' || p_key,0));
  select * into v_request from public.employee_create_requests
    where organization_id=p_org and action_id=p_action and request_key=p_key;
  if found then
    if v_request.profile_id is distinct from p_actor then raise exception 'Request key belongs to another employee' using errcode='42501'; end if;
    if v_request.input is distinct from p_input then raise exception 'Request key was already used for different contents' using errcode='22023'; end if;
    if v_request.status='rejected' then raise exception 'This request was rejected' using errcode='22023'; end if;
    return coalesce(v_request.result,jsonb_build_object('approvalRequestId',v_request.id,'status','pending_approval'));
  end if;
  if p_action='purchases.create' and p_input->>'operation' is distinct from 'purchase_order' then
    select exists(select 1 from public.purchase_transactions where organization_id=p_org and request_key=p_key) into v_old_purchase;
    if v_old_purchase or v_settings->>'auto_approve'='true' then
      return public.write_employee_purchase(p_org,p_actor,p_input || jsonb_build_object('request_key',p_key));
    end if;
  end if;

  if p_action in ('purchases.create','expenses.create') then
    v_posting:=public.employee_named_posting(p_org,p_input-'payment_parts',p_action='expenses.create'
      or (coalesce(p_input->>'payment_type','cash')='cash' and p_input->>'operation' is distinct from 'purchase_order'));
    if p_input?'payment_parts' then
      if p_action<>'purchases.create' or p_input->>'operation'='purchase_order'
        or coalesce(p_input->>'payment_type','cash')<>'cash' or v_posting<>'{}' then
        raise exception 'Multiple payments require a paid purchase invoice without a single account' using errcode='22023';
      end if;
      v_posting:=jsonb_build_object('payment_parts',public.invoice_payment_parts(p_org,p_input->'payment_parts'));
    end if;
  end if;
  insert into public.employee_create_requests(organization_id,profile_id,action_id,request_key,input,posting_snapshot)
  values(p_org,p_actor,p_action,p_key,p_input,v_posting) returning * into v_request;
  if v_settings->>'auto_approve'='true' then
    return public.process_employee_create_request(null,v_request.id,true,true)->'result';
  end if;
  insert into public.notifications(organization_id,recipient_profile_id,category,title,body,entity_type,entity_id,channel,is_read)
  select p_org,p.id,'approval','Create request pending approval',p_action || ' awaits your approval.',
    'employee_create_request',v_request.id,'in_app',false from public.profiles p
  where p.organization_id=p_org and p.role='owner' and p.is_active is distinct from false;
  return jsonb_build_object('approvalRequestId',v_request.id,'status','pending_approval');
end;
$$;
revoke all on function public.submit_employee_create_request(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.submit_employee_create_request(uuid,uuid,text,text,jsonb) to service_role;

create function public.list_employee_create_requests(p_employee uuid)
returns setof public.employee_create_requests language sql stable security definer set search_path='' as $$
  select q.* from public.employee_create_requests q join public.profiles owner
    on owner.organization_id=q.organization_id and owner.id=auth.uid() and owner.role='owner' and owner.is_active is distinct from false
    join public.employees e on e.organization_id=q.organization_id and e.profile_id=q.profile_id and e.id=p_employee
    join public.employee_action_cutover_orgs c on c.organization_id=q.organization_id
  where q.status='pending' order by q.created_at limit 100
$$;
revoke all on function public.list_employee_create_requests(uuid) from public,anon;
grant execute on function public.list_employee_create_requests(uuid) to authenticated;

create function public.write_employee_purchase_order(p_org uuid,p_actor uuid,p_input jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_order uuid;
  v_number text;
  v_supplier uuid:=nullif(p_input->>'supplier_id','')::uuid;
  v_lines jsonb:=p_input->'lines';
  v_date date:=nullif(p_input->>'order_date','')::date;
  v_expected date:=nullif(p_input->>'expected_date','')::date;
begin
  if jsonb_typeof(v_lines) is distinct from 'array' or not exists(
    select 1 from public.suppliers where id=v_supplier and organization_id=p_org
  ) then raise exception 'Choose a valid supplier and purchase order lines' using errcode='22023'; end if;
  if jsonb_array_length(v_lines) not between 1 and 500 or v_expected<v_date or length(p_input->>'notes')>500
    or exists (select 1 from jsonb_to_recordset(v_lines) l(product_id uuid,quantity numeric,unit_price numeric,unit_mode text,batch_number text,expiry_date date)
      left join public.products p on p.organization_id=p_org and p.id=l.product_id
      where p.id is null or l.quantity is null or l.quantity<=0 or l.quantity<>round(l.quantity,2)
        or l.quantity::text in ('NaN','Infinity','-Infinity')
        or (l.unit_price is not null and (l.unit_price<0 or l.unit_price::text in ('NaN','Infinity','-Infinity')))
        or coalesce(l.unit_mode,'main') not in ('main','subunit')
        or (l.unit_mode='subunit' and coalesce(p.units_per_pack,0)<=0) or length(l.batch_number)>100
        or l.expiry_date<coalesce(v_date,current_date))
  then raise exception 'Check purchase order dates, quantities and prices' using errcode='22023'; end if;
  v_number:=public.next_invoice_number(p_org,'purchase_order')::text;
  v_number:='PO-' || lpad(v_number,greatest(6,length(v_number)),'0');
  insert into public.purchase_orders(organization_id,po_number,supplier_id,order_date,expected_date,notes,status,created_by_profile_id)
  values(p_org,v_number,v_supplier,v_date,v_expected,nullif(btrim(p_input->>'notes'),''),'ordered',p_actor) returning id into v_order;
  insert into public.purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_price,unit_mode,batch_number,expiry_date)
  select v_order,l.product_id,l.quantity,l.unit_price,coalesce(l.unit_mode,'main'),l.batch_number,l.expiry_date
  from jsonb_to_recordset(v_lines) l(product_id uuid,quantity numeric,unit_price numeric,unit_mode text,batch_number text,expiry_date date);
  return jsonb_build_object('id',v_order,'po_number',v_number);
end;
$$;
revoke all on function public.write_employee_purchase_order(uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.process_employee_create_request(p_employee uuid,p_request uuid,p_approve boolean,p_automatic boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_request public.employee_create_requests%rowtype;
  v_result jsonb;
  v_table text;
  v_fields text[];
  v_values text;
  v_columns text;
  v_payload jsonb;
begin
  -- Match the submission lock before taking the row lock.
  select q.* into v_request from public.employee_create_requests q join public.profiles owner
    on owner.organization_id=q.organization_id and owner.id=case when p_automatic then q.profile_id else auth.uid() end
      and (p_automatic or owner.role='owner') and owner.is_active is distinct from false
    join public.employees e on e.organization_id=q.organization_id and e.profile_id=q.profile_id and (p_automatic or e.id=p_employee)
    join public.employee_action_cutover_orgs c on c.organization_id=q.organization_id
    where q.id=p_request;
  if not found or p_approve is null then raise exception 'Approval request is unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_request.organization_id::text || ':' || v_request.request_key,0));
  select * into v_request from public.employee_create_requests where id=p_request for update;
  if v_request.status<>'pending' then
    return jsonb_build_object('status',v_request.status,'result',v_request.result);
  end if;

  if p_approve then
    if v_request.action_id='purchases.create' and v_request.input->>'operation'='purchase_order' then
      v_result := public.write_employee_purchase_order(v_request.organization_id,v_request.profile_id,v_request.input);
    elsif v_request.action_id='purchases.create' then
      v_result := public.write_employee_purchase(v_request.organization_id,v_request.profile_id,
        v_request.input || jsonb_build_object('request_key',v_request.request_key),v_request.posting_snapshot);
    else
      case v_request.action_id
        when 'customers.create' then
          v_table:='customers'; v_fields:=array['id','customer_name','shop_name','organization_name','contact_person','phone','whatsapp',
            'city','area','address','shipping_address','customer_type','notes','credit_limit','credit_days','credit_policy','allow_over_limit',
            'allow_overdue_sales','preferred_payment_method','assigned_salesman_id','assigned_territory_id','visit_frequency','priority','latitude','longitude'];
        when 'suppliers.create' then
          v_table:='suppliers'; v_fields:=array['id','supplier_name','contact_person','phone','whatsapp','city','area','notes','credit_limit',
            'credit_days','credit_policy','preferred_payment_method','allow_over_limit','allow_overdue_sales'];
        when 'territories.create' then
          v_table:='territories'; v_fields:=array['name','description','is_active','center_lat','center_lng','radius_km'];
        when 'routes.create' then
          v_table:='sales_routes'; v_fields:=array['name','territory_id','description','route_frequency','is_active','assigned_salesman_id'];
        when 'products.create' then
          v_table:='products'; v_fields:=array['name','brand_id','category_id','unit_type','subunit_type','units_per_pack','sku','barcode',
            'last_purchase_price','default_purchase_price','default_selling_price','minimum_stock_level','reorder_level',
            'track_batch','track_expiry','overselling_policy','is_active'];
        when 'expenses.create' then
          v_table:='expenses'; v_fields:=array['expense_type','amount','notes','expense_date','supplier_id','customer_id',
            'purchase_transaction_id','sales_transaction_id','request_key','created_by_profile_id',
            'payment_account_id','account_currency','account_amount','exchange_rate'];
        else raise exception 'This action does not have an approval writer' using errcode='22023';
      end case;
      v_payload:=v_request.input || jsonb_build_object('organization_id',v_request.organization_id);
      if v_request.action_id='expenses.create' then
        v_payload:=(v_payload-array['payment_account_id','account_currency','account_amount','exchange_rate'])
          || public.employee_named_posting(v_request.organization_id,v_request.posting_snapshot,true,true)
          || jsonb_build_object('request_key',v_request.request_key,'created_by_profile_id',v_request.profile_id);
        if v_payload->>'payment_account_id' is null then
          v_payload:=v_payload-array['payment_account_id','account_currency','account_amount','exchange_rate'];
        end if;
      end if;
      if v_request.action_id in ('expenses.create','products.create') then
        perform public.employee_wizard_validate_create_links(v_request.organization_id,v_request.action_id,v_payload);
      end if;
      if v_payload->>'assigned_salesman_id' is not null and not exists(select 1 from public.employees
        where organization_id=v_request.organization_id and id=(v_payload->>'assigned_salesman_id')::uuid and status='active') then
        raise exception 'Assigned employee is unavailable' using errcode='22023';
      end if;
      if coalesce(v_payload->>'assigned_territory_id',v_payload->>'territory_id') is not null and not exists(select 1 from public.territories
        where organization_id=v_request.organization_id and id=coalesce(v_payload->>'assigned_territory_id',v_payload->>'territory_id')::uuid) then
        raise exception 'Territory is unavailable' using errcode='22023';
      end if;
      select string_agg(format('%I',k),','),string_agg(format('r.%I',k),',')
        into v_columns,v_values from unnest(v_fields || array['organization_id']) k where v_payload ? k;
      execute format('insert into public.%1$I as inserted (%2$s) select %3$s from jsonb_populate_record(null::public.%1$I,$1) r returning jsonb_build_object(''id'',inserted.id)',v_table,v_columns,v_values)
        into v_result using v_payload;
    end if;
  end if;
  update public.employee_create_requests set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_by=case when p_automatic then null else auth.uid() end,reviewed_at=now(),result=v_result where id=p_request returning * into v_request;
  insert into public.audit_logs(organization_id,actor_profile_id,action,entity_type,entity_id,description,new_values)
  values(v_request.organization_id,case when p_automatic then v_request.profile_id else auth.uid() end,v_request.status,
    'employee_create_request',v_request.id,case when p_automatic then 'Auto-approved ' else 'Reviewed ' end || v_request.action_id,
    jsonb_build_object('createdBy',v_request.profile_id,'resultId',coalesce(v_result->'id',v_result#>'{transaction,id}')));
  if not p_automatic then
    insert into public.notifications(organization_id,recipient_profile_id,category,title,body,entity_type,entity_id,channel,is_read)
    values(v_request.organization_id,v_request.profile_id,'approval',
      case when p_approve then 'Create request approved' else 'Create request rejected' end,
      v_request.action_id || ' was ' || v_request.status || '.','employee_create_request',v_request.id,'in_app',false);
  end if;
  return jsonb_build_object('status',v_request.status,'result',v_result);
end;
$$;
revoke all on function public.process_employee_create_request(uuid,uuid,boolean,boolean) from public,anon,authenticated,service_role;
create function public.review_employee_create_request(p_employee uuid,p_request uuid,p_approve boolean)
returns jsonb language sql security definer set search_path='' as $$
  select public.process_employee_create_request(p_employee,p_request,p_approve,false)
$$;
revoke all on function public.review_employee_create_request(uuid,uuid,boolean) from public,anon;
grant execute on function public.review_employee_create_request(uuid,uuid,boolean) to authenticated;

-- Bridge the two existing browser writers. Return null in legacy mode and
-- for an authorized immediate save. The browser's actual INSERT still runs
-- under its own RLS. Only typed and org-scoped columns can reach review.
create function public.request_browser_create_approval(p_org uuid,p_action text,p_key uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_input jsonb;
begin
  if not exists(select 1 from public.profiles p where p.id=v_actor and p.organization_id=p_org and p.is_active is distinct from false) then
    raise exception 'Active workspace membership required' using errcode='42501';
  end if;
  if not public.employee_direct_action_cutover(p_org)
    or public.employee_direct_action_allowed(p_org,'ownership.manage') then return null; end if;
  if (p_action not in ('products.create','expenses.create') and
     (p_action is distinct from 'purchases.create' or p_input->>'operation' is distinct from 'purchase_order'))
    or p_key is null or jsonb_typeof(p_input) is distinct from 'object'
    or length(p_input::text)>12000 then raise exception 'Invalid create request' using errcode='22023'; end if;
  v_input:=p_input-array['organization_id','updated_at','request_key'];
  if p_action='products.create' then
    if nullif(btrim(v_input->>'name'),'') is null or nullif(btrim(v_input->>'unit_type'),'') is null then
      raise exception 'Product name and unit are required' using errcode='22023';
    end if;
  elsif p_action='expenses.create' and (nullif(btrim(v_input->>'expense_type'),'') is null or
    coalesce((v_input->>'amount')::numeric,0)<=0 or v_input->>'amount' in ('NaN','Infinity','-Infinity')) then
    raise exception 'Expense type and positive amount are required' using errcode='22023';
  end if;
  return public.submit_employee_create_request(p_org,v_actor,p_action,p_key::text,v_input);
end;
$$;
revoke all on function public.request_browser_create_approval(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.request_browser_create_approval(uuid,text,uuid,jsonb) to authenticated;
commit;
