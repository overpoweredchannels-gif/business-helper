-- Requires the Business Settings payment posting schema, employee assignments
-- and 20261226_employee_action_route_cutover.sql.
-- Run after Business Settings migrations 2–4. This file uses 06B settlement
-- columns and 06E draft and invoice columns without calling 06C/06D RPCs.
-- Empty employee_action_cutover_orgs preserves live behavior. Do not activate here.
-- Idempotent completion variant: safe to re-run after a partial application.
-- Existing split_tender columns, employee_sale_approval_requests and
-- write_sale_payment_parts are kept as-is; missing objects (for example
-- employee_sales_customer_allowed, required by 20261230) are created, and
-- already-transformed RPC definitions are detected and left untouched.
begin;

alter table public.sales_transactions add column if not exists split_tender jsonb;
alter table public.sales_orders add column if not exists split_tender jsonb;

-- Replace only the newly created settlement identified by the invoice
-- writer. Unrelated same-amount payments are never selected or deleted.
do $completion$
begin
  if to_regprocedure('public.write_sale_payment_parts(uuid,uuid,uuid,uuid,date,uuid,jsonb)') is null then
    execute $fn$
create or replace function public.write_sale_payment_parts(p_org uuid,p_sale uuid,p_customer uuid,p_actor uuid,p_date date,
  p_settlement uuid,p_parts jsonb)
returns void language plpgsql set search_path='' as $$
declare
  v_part jsonb;
  v_id uuid;
  v_method text;
begin
  for v_part in select value from jsonb_array_elements(p_parts) loop
    v_method:=case when v_part->>'payment_account_id' is null then 'cash' else 'bank' end;
    if p_settlement is not null then
      update public.customer_payments set amount=(v_part->>'amount')::numeric,
        payment_method=v_method,payment_account_id=(v_part->>'payment_account_id')::uuid,
        account_currency=v_part->>'account_currency',account_amount=(v_part->>'account_amount')::numeric,
        exchange_rate=(v_part->>'exchange_rate')::numeric
        where organization_id=p_org and id=p_settlement and customer_id=p_customer;
      if not found then raise exception 'Missing initial sale settlement'; end if;
      update public.customer_payment_allocations set amount=(v_part->>'amount')::numeric
        where organization_id=p_org and customer_payment_id=p_settlement and sales_transaction_id=p_sale;
      if not found then raise exception 'Missing initial sale allocation'; end if;
      p_settlement:=null;
    else
      insert into public.customer_payments(organization_id,customer_id,amount,payment_date,payment_method,
        created_by_profile_id,payment_account_id,account_currency,account_amount,exchange_rate)
      values(p_org,p_customer,(v_part->>'amount')::numeric,p_date,v_method,p_actor,
        (v_part->>'payment_account_id')::uuid,v_part->>'account_currency',
        (v_part->>'account_amount')::numeric,(v_part->>'exchange_rate')::numeric) returning id into v_id;
      insert into public.customer_payment_allocations(organization_id,customer_payment_id,sales_transaction_id,amount)
      values(p_org,v_id,p_sale,(v_part->>'amount')::numeric);
    end if;
  end loop;
  update public.sales_transactions set split_tender=p_parts where organization_id=p_org and id=p_sale;
end;
$$;
revoke all on function public.write_sale_payment_parts(uuid,uuid,uuid,uuid,date,uuid,jsonb) from public,anon,authenticated,service_role;
$fn$;
  end if;
end;
$completion$;

-- Match the posted-sale quantity precision before routing POS lines through
-- draft orders. Keep the integer capacity of the original numeric(14,2).
do $$
begin
  if exists (select 1 from information_schema.columns
    where table_schema='public' and table_name='sales_order_items'
      and column_name in ('quantity_ordered','quantity_delivered','bonus')
      and (numeric_precision is distinct from 15 or numeric_scale is distinct from 3)) then
    alter table public.sales_order_items
      alter column quantity_ordered type numeric(15,3),
      alter column quantity_delivered type numeric(15,3),
      alter column bonus type numeric(15,3);
  end if;
end;
$$;

create table if not exists public.employee_sale_approval_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null,
  created_by_profile_id uuid not null,
  request_input jsonb not null,
  posting_snapshot jsonb not null default '{}'::jsonb,
  sales_order_id uuid not null,
  order_number text not null,
  primary key (organization_id, request_id)
);
alter table public.employee_sale_approval_requests
  add column if not exists posting_snapshot jsonb not null default '{}'::jsonb;
alter table public.employee_sale_approval_requests enable row level security;
revoke all on public.employee_sale_approval_requests from public, anon, authenticated, service_role;

create or replace function public.employee_sales_customer_allowed(p_org uuid, p_action text, p_customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with actor_grant as (
    select public.current_employee_action_grant(p_org,p_action)#>'{grant,settings}' as settings
  )
  select exists (select 1 from public.profiles where id=auth.uid() and organization_id=p_org and role='owner' and is_active is distinct from false)
    or exists (select 1 from actor_grant where jsonb_typeof(settings)='object'
      and case when p_action='sales.create' then jsonb_typeof(settings->'auto_approve')='boolean'
        and settings-array['customer_scope','auto_approve']='{}'::jsonb
      else p_action in ('sales.view_own','sales.view_all','sales.return') and settings-'customer_scope'='{}'::jsonb end
      and (settings->>'customer_scope'='all' or (settings->>'customer_scope'='assigned'
        and public.employee_may_read_customer(p_org,p_customer,auth.uid()))))
$$;
revoke all on function public.employee_sales_customer_allowed(uuid,text,uuid) from public, anon;
grant execute on function public.employee_sales_customer_allowed(uuid,text,uuid) to authenticated;

-- Called behind the same sale request lock as the posted-invoice RPC. It
-- replays only to the original caller and survives a later approval decision.
create or replace function public.read_employee_sale_approval_request(p_org uuid, p_request uuid, p_input jsonb default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_request public.employee_sale_approval_requests%rowtype;
begin
  select * into v_request from public.employee_sale_approval_requests where organization_id = p_org and request_id = p_request;
  if not found then return null; end if;
  if v_request.created_by_profile_id is distinct from auth.uid() then
    raise exception 'Request id belongs to another actor' using errcode = '42501';
  end if;
  if p_input is not null and v_request.request_input is distinct from p_input then
    raise exception 'Request id was already used for different sale contents' using errcode = '22023';
  end if;
  return jsonb_build_object('status','submitted_for_approval','orderNumber',v_request.order_number,'orderId',v_request.sales_order_id);
end;
$$;
revoke all on function public.read_employee_sale_approval_request(uuid,uuid,jsonb) from public, anon, authenticated;

create or replace function public.queue_employee_sale_approval(p_org uuid, p_request uuid, p_input jsonb, p_customer uuid, p_sale_date date,
  p_payment text, p_discount numeric, p_discount_type text, p_tax numeric, p_cash numeric, p_credit_days integer,p_total numeric)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_number text;
  v_order uuid;
  v_posting jsonb;
begin
  v_posting:=public.employee_named_posting(p_org,p_input-'payment_parts',p_payment in ('cash','card') and p_total>0);
  if p_input?'payment_parts' then
    if v_posting<>'{}' or p_payment not in ('cash','card') then
      raise exception 'Multiple payments require a paid invoice without a single account' using errcode='22023';
    end if;
    v_posting:=jsonb_build_object('payment_parts',public.invoice_payment_parts(p_org,p_input->'payment_parts'));
    perform public.assert_invoice_payment_total(v_posting->'payment_parts',p_total);
  end if;
  v_number := public.next_invoice_number(p_org,'sales_order')::text;
  v_number := 'SO-' || lpad(v_number,greatest(6,length(v_number)),'0');
  insert into public.sales_orders(organization_id,so_number,customer_id,order_date,expected_date,notes,status,payment_type,
    invoice_discount,invoice_discount_type,tax_rate,cash_received,credit_days,created_by_profile_id)
  values (p_org,v_number,p_customer,p_sale_date,nullif(p_input->>'expected_date','')::date,nullif(p_input->>'notes',''),'pending_approval',p_payment,
    p_discount,p_discount_type,p_tax,p_cash,p_credit_days,auth.uid()) returning id into v_order;
  if v_posting?'payment_parts' then
    update public.sales_orders set split_tender=v_posting->'payment_parts' where id=v_order and organization_id=p_org;
  elsif v_posting<>'{}'::jsonb then
    update public.sales_orders set payment_account_id=(v_posting->>'payment_account_id')::uuid,
      account_currency=v_posting->>'account_currency',account_amount=(v_posting->>'account_amount')::numeric,
      exchange_rate=(v_posting->>'exchange_rate')::numeric where id=v_order and organization_id=p_org;
  end if;
  insert into public.sales_order_items(sales_order_id,product_id,quantity_ordered,quantity_delivered,unit_price,discount,unit_mode,bonus)
  select v_order,(line->>'product_id')::uuid,(line->>'quantity')::numeric,0,(line->>'selling_price')::numeric,
    coalesce(nullif(line->>'discount','')::numeric,0),coalesce(nullif(line->>'unit_mode',''),'main'),coalesce(nullif(line->>'bonus','')::numeric,0)
  from jsonb_array_elements(p_input->'lines') as line;
  insert into public.employee_sale_approval_requests
    (organization_id,request_id,created_by_profile_id,request_input,posting_snapshot,sales_order_id,order_number)
    values (p_org,p_request,auth.uid(),p_input,v_posting,v_order,v_number);
  insert into public.notifications(organization_id,recipient_profile_id,category,title,body,entity_type,entity_id,channel,is_read)
  select p_org,p.id,'draft_sale','New draft sale pending approval',v_number || ' awaits your approval.',
    'sales_order',v_order,'in_app',false from public.profiles p
  where p.organization_id=p_org and p.role='owner' and p.is_active is distinct from false;
  return public.read_employee_sale_approval_request(p_org,p_request,p_input);
end;
$$;
revoke all on function public.queue_employee_sale_approval(uuid,uuid,jsonb,uuid,date,text,numeric,text,numeric,numeric,integer,numeric) from public,anon,authenticated,service_role;

-- The deployed invoice RPC may include the held-sale and credit changes from
-- separate SQL releases. Replace only the named guard and insert points. A
-- missing or changed anchor aborts the whole migration for review.
-- Production anchors verified 2026-12-28: both create_sales_invoice_atomic
-- and get_sales_invoice_request_status guard on
-- sales_tool_allowed(v_org, 'owner'), NOT 'invoice'. The status replacement
-- below preserves that owner guard exactly; it must not be widened to the
-- 'invoice' tool. The only added status paths are the cutover sales.create
-- check and the split-approval creator reading their own request.
do $migration$
declare
  v_definition text;
  v_before text;
begin
  if to_regprocedure('public.employee_sale_write(uuid,jsonb,uuid)') is null then
  v_definition := pg_get_functiondef('public.create_sales_invoice_atomic(uuid,jsonb)'::regprocedure);
  v_before := v_definition;
  v_definition := replace(v_definition, $old$if v_org is null or not public.sales_tool_allowed(v_org, 'owner') then$old$,
    $new$if v_org is null or not (case when p_approved_creator is not null then true when public.employee_direct_action_cutover(v_org)
    then public.employee_sales_customer_allowed(v_org, 'sales.create', nullif(p_input->>'customer_id','')::uuid)
    when p_input?'payment_parts' and p_input->'request_split_review'='true'::jsonb
      then public.sales_tool_allowed(v_org,'invoice')
    else public.sales_tool_allowed(v_org, 'owner') end) then$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice permission guard'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  v_fingerprint := md5(p_input::text);$old$,$new$  if public.employee_direct_action_cutover(v_org) and not public.employee_direct_action_allowed(v_org,'ownership.manage')
    and coalesce((p_input->>'credit_override_confirmed')::boolean,false) then
    raise exception 'Owner credit override is required' using errcode = '42501';
  end if;
  v_fingerprint := md5(p_input::text);$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice fingerprint'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  select * into v_existing from public.sales_transactions$old$,$new$  if p_approved_creator is null and (public.employee_direct_action_cutover(v_org) or p_input?'payment_parts') then
    declare v_approval jsonb := public.read_employee_sale_approval_request(v_org,p_request_id,p_input);
    begin if v_approval is not null then return v_approval; end if; end;
  end if;
  select * into v_existing from public.sales_transactions$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice replay lookup'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  v_sequence := public.next_invoice_number(v_org, 'sales');$old$,$new$  if p_approved_creator is null and (
    (public.employee_direct_action_cutover(v_org) and not public.employee_direct_action_allowed(v_org,'sales.create',true))
    or (not public.employee_direct_action_cutover(v_org) and p_input?'payment_parts' and p_input->'request_split_review'='true'::jsonb)
  ) then
    return public.queue_employee_sale_approval(v_org,p_request_id,p_input,v_customer.id,v_sale_date,v_payment_type,
      v_invoice_discount_input,v_invoice_discount_type,v_tax_rate,v_cash_received,v_due_date-v_sale_date,v_total);
  end if;
  v_sequence := public.next_invoice_number(v_org, 'sales');$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice posting boundary'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  return public.sales_atomic_result(v_sale.id, false);$old$,$new$  if p_input?'payment_parts' then
    declare
      v_parts jsonb;
    begin
      if v_payment_type not in ('cash','card') or public.employee_named_posting(v_org,p_input-'payment_parts',true)<>'{}' then
        raise exception 'Multiple payments require a paid invoice without a single account' using errcode='22023';
      end if;
      v_parts:=public.invoice_payment_parts(v_org,p_input->'payment_parts',p_approved_creator is not null);
      perform public.assert_invoice_payment_total(v_parts,v_total);
      perform public.write_sale_payment_parts(v_org,v_sale.id,v_customer.id,v_actor,v_sale_date,v_item_id,v_parts);
    end;
  elsif public.employee_direct_action_cutover(v_org) then
    declare
      v_posting jsonb := public.employee_named_posting(v_org,p_input,v_payment_type in ('cash','card') and v_total>0,p_approved_creator is not null);
    begin
      if v_posting<>'{}'::jsonb then
        update public.sales_transactions set payment_account_id=(v_posting->>'payment_account_id')::uuid,
          account_currency=v_posting->>'account_currency',account_amount=(v_posting->>'account_amount')::numeric,
          exchange_rate=(v_posting->>'exchange_rate')::numeric where id=v_sale.id and organization_id=v_org;
        update public.customer_payments set payment_account_id=(v_posting->>'payment_account_id')::uuid,
          account_currency=v_posting->>'account_currency',account_amount=(v_posting->>'account_amount')::numeric,
          exchange_rate=(v_posting->>'exchange_rate')::numeric
          where id=v_item_id and organization_id=v_org;
        if not found then raise exception 'Sale settlement is missing' using errcode='22023'; end if;
      end if;
    end;
  end if;
  return public.sales_atomic_result(v_sale.id, false);$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice result'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,'public.create_sales_invoice_atomic(p_request_id uuid, p_input jsonb)',
    'public.employee_sale_write(p_request_id uuid, p_input jsonb, p_approved_creator uuid)');
  if v_definition = v_before then raise exception 'Unrecognized invoice RPC signature'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,'v_actor uuid := auth.uid();','v_actor uuid := coalesce(p_approved_creator,auth.uid());');
  if v_definition = v_before then raise exception 'Unrecognized invoice actor'; end if;
  execute v_definition;
  end if;

  v_definition := pg_get_functiondef('public.get_sales_invoice_request_status(uuid)'::regprocedure);
  if position('employee_sale_approval_requests' in v_definition) = 0 then
  v_before := v_definition;
  v_definition := replace(v_definition,$old$if v_org is null or not public.sales_tool_allowed(v_org, 'owner') then$old$,
    $new$if v_org is null or (not public.employee_direct_action_cutover(v_org) and not public.sales_tool_allowed(v_org,'owner')
      and not exists(select 1 from public.employee_sale_approval_requests r where r.organization_id=v_org
        and r.request_id=p_request_id and r.created_by_profile_id=auth.uid() and r.posting_snapshot?'payment_parts')) then$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice status guard'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  select * into v_sale from public.sales_transactions$old$,$new$  if public.employee_direct_action_cutover(v_org) then
    if not public.employee_direct_action_allowed(v_org,'sales.create') then
      return jsonb_build_object('status','access_revoked');
    end if;
  end if;
  declare v_approval jsonb := public.read_employee_sale_approval_request(v_org,p_request_id);
  begin if v_approval is not null then return v_approval; end if; end;
  select * into v_sale from public.sales_transactions$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice status lookup'; end if;
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  return jsonb_build_object('status','confirmed','result',public.sales_atomic_result(v_sale.id,true));$old$,$new$  if public.employee_direct_action_cutover(v_org)
    and not public.employee_sales_customer_allowed(v_org,'sales.create',v_sale.customer_id) then
    return jsonb_build_object('status','access_revoked');
  end if;
  return jsonb_build_object('status','confirmed','result',public.sales_atomic_result(v_sale.id,true));$new$);
  if v_definition = v_before then raise exception 'Unrecognized invoice status response'; end if;
  execute v_definition;
  end if;
end;
$migration$;

revoke all on function public.employee_sale_write(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
create or replace function public.create_sales_invoice_atomic(p_request_id uuid,p_input jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.employee_sale_write(p_request_id,p_input,null)
$$;
revoke all on function public.create_sales_invoice_atomic(uuid,jsonb) from public,anon;
grant execute on function public.create_sales_invoice_atomic(uuid,jsonb) to authenticated;

-- A versioned entry point makes a pre-migration server fail before the
-- old RPC can accept an invoice while ignoring the split fields.
create or replace function public.create_sales_invoice_with_parts(p_request_id uuid,p_input jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select public.employee_sale_write(p_request_id,p_input,null)
$$;
revoke all on function public.create_sales_invoice_with_parts(uuid,jsonb) from public,anon;
grant execute on function public.create_sales_invoice_with_parts(uuid,jsonb) to authenticated;

-- The stored draft, never the review payload, decides the employee, account,
-- items and request ID. Approval locks the draft and posts all records in
-- the same transaction. Retrying a committed review returns its invoice.
create or replace function public.approve_employee_sale_request(p_draft uuid,p_cash_received numeric default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_request public.employee_sale_approval_requests%rowtype;
  v_status text;
  v_input jsonb;
  v_result jsonb;
  v_existing uuid;
begin
  select p.organization_id into v_org from public.profiles p
    where p.id=v_actor and p.is_active is distinct from false;
  if v_org is null then raise exception 'Active organization membership required' using errcode='42501'; end if;
  select * into v_request from public.employee_sale_approval_requests
    where sales_order_id=p_draft and organization_id=v_org;
  if not found then return null; end if;
  if public.employee_direct_action_cutover(v_org) then
    if not public.employee_direct_action_allowed(v_org,'approvals.sales_review') then
      raise exception 'Sales approval access required' using errcode='42501';
    end if;
  else
    if not (v_request.posting_snapshot?'payment_parts') then return null; end if;
    if not public.sales_tool_allowed(v_org,'owner') then
      raise exception 'Sales approval access required' using errcode='42501';
    end if;
  end if;
  if v_request.created_by_profile_id=v_actor then raise exception 'You cannot review your own draft' using errcode='42501'; end if;
  select status into v_status from public.sales_orders where id=p_draft and organization_id=v_org for update;
  if v_status='converted' then
    select id into v_existing from public.sales_transactions where organization_id=v_org
      and request_id=v_request.request_id and created_by_profile_id=v_request.created_by_profile_id;
    if v_existing is null then raise exception 'Approved invoice could not be found' using errcode='22023'; end if;
    return public.sales_atomic_result(v_existing,true);
  end if;
  if v_status is distinct from 'pending_approval' then raise exception 'Draft is not pending approval' using errcode='22023'; end if;
  v_input:=(v_request.request_input-array['payment_account_id','account_currency','account_amount','exchange_rate'])
    || v_request.posting_snapshot;
  if p_cash_received is not null then
    v_input:=v_input || jsonb_build_object('cash_received',p_cash_received);
  end if;
  v_result:=public.employee_sale_write(v_request.request_id,v_input,v_request.created_by_profile_id);
  update public.sales_orders set status='converted' where id=p_draft and organization_id=v_org;
  insert into public.notifications(organization_id,recipient_profile_id,category,title,body,entity_type,entity_id,channel,is_read)
    values(v_org,v_request.created_by_profile_id,'draft_sale','Draft sale approved',
      v_request.order_number || ' was approved.','sales_order',p_draft,'in_app',false);
  insert into public.audit_logs(organization_id,actor_profile_id,action,entity_type,entity_id,entity_label,description)
    values(v_org,v_actor,'draft_sale_approved','sales_order',p_draft,v_request.order_number,'Approved employee draft sale.');
  return v_result;
end;
$$;
revoke all on function public.approve_employee_sale_request(uuid,numeric) from public,anon;
grant execute on function public.approve_employee_sale_request(uuid,numeric) to authenticated;

create or replace function public.employee_sales_row_visible(p_org uuid, p_customer uuid, p_creator uuid)
returns boolean language sql stable set search_path = '' as $$
  select public.employee_sales_customer_allowed(p_org,'sales.view_all',p_customer)
    or (p_creator = auth.uid() and public.employee_sales_customer_allowed(p_org,'sales.view_own',p_customer))
$$;
revoke all on function public.employee_sales_row_visible(uuid,uuid,uuid) from public, anon;
grant execute on function public.employee_sales_row_visible(uuid,uuid,uuid) to authenticated;

-- Phase 11 already provides the tenant and parent policies. Replace its
-- restrictive SELECT predicates in place for pilot orgs. Preserve the exact
-- legacy clauses on all organizations outside the pilot.
alter policy sales_access_read on public.sales_transactions using (
  case when public.employee_direct_action_cutover(organization_id)
    then public.employee_sales_row_visible(organization_id,customer_id,created_by_profile_id)
    else public.sales_tool_allowed(organization_id,'owner') or (created_by_profile_id=auth.uid() and (
      public.sales_tool_allowed(organization_id,'invoice') or public.sales_tool_allowed(organization_id,'history') or
      public.sales_tool_allowed(organization_id,'report') or public.sales_tool_allowed(organization_id,'returns') or
      public.sales_tool_allowed(organization_id,'loadform') or public.sales_tool_allowed(organization_id,'invoices')))
  end
);
alter policy sales_access_read on public.sales_orders using (
  case when public.employee_direct_action_cutover(organization_id)
    then public.employee_sales_row_visible(organization_id,customer_id,created_by_profile_id)
    else public.sales_tool_allowed(organization_id,'owner') or (created_by_profile_id=auth.uid() and (
      public.sales_tool_allowed(organization_id,'orders') or public.sales_tool_allowed(organization_id,'invoice') or
      public.sales_tool_allowed(organization_id,'history')))
  end
);

-- Employees post and submit through the checked RPCs. An older permissive
-- browser policy or a legacy owner tick cannot write financial rows in a pilot.
do $$
declare v_table text; v_org text; v_predicate text;
begin
  for v_table,v_org in select * from (values
    ('sales_transactions','organization_id'),('sales_orders','organization_id'),
    ('sales_items','(select p.organization_id from public.sales_transactions p where p.id=sales_transaction_id)'),
    ('sales_order_items','(select p.organization_id from public.sales_orders p where p.id=sales_order_id)')
  ) as scopes(table_name,org_expression) loop
    v_predicate := format('(not public.employee_direct_action_cutover(%1$s) or public.employee_direct_action_allowed(%1$s,''ownership.manage''))',v_org);
    execute format('drop policy if exists wizard_sales_insert on public.%I',v_table);
    execute format('drop policy if exists wizard_sales_update on public.%I',v_table);
    execute format('drop policy if exists wizard_sales_delete on public.%I',v_table);
    execute format('create policy wizard_sales_insert on public.%I as restrictive for insert to authenticated with check (%s)',v_table,v_predicate);
    execute format('create policy wizard_sales_update on public.%I as restrictive for update to authenticated using (%s) with check (%s)',v_table,v_predicate,v_predicate);
    execute format('create policy wizard_sales_delete on public.%I as restrictive for delete to authenticated using (%s)',v_table,v_predicate);
  end loop;
end;
$$;

-- For pilot orgs the validated RPC below is the sole employee return writer.
-- Legacy clients outside the pilot continue through the original policy.
alter policy sales_access_scope on public.sales_returns using (
  case when public.employee_direct_action_cutover(organization_id)
    then public.employee_direct_action_allowed(organization_id,'ownership.manage') or
      (created_by_profile_id=auth.uid() and public.employee_sales_customer_allowed(organization_id,'sales.return',customer_id))
    else public.sales_tool_allowed(organization_id,'owner') or (public.sales_tool_allowed(organization_id,'returns') and
      created_by_profile_id=auth.uid() and exists(select 1 from public.sales_transactions st where st.id=sales_transaction_id
        and st.organization_id=sales_returns.organization_id and st.created_by_profile_id=auth.uid()))
  end
);
do $$
declare v_table text; v_scope text;
begin
  foreach v_table in array array['sales_returns','sales_return_items'] loop
    v_scope := case when v_table = 'sales_returns' then 'organization_id' else
      '(select r.organization_id from public.sales_returns r where r.id=sales_return_id)' end;
    execute format('drop policy if exists wizard_return_insert on public.%I',v_table);
    execute format('drop policy if exists wizard_return_update on public.%I',v_table);
    execute format('drop policy if exists wizard_return_delete on public.%I',v_table);
    execute format('create policy wizard_return_insert on public.%I as restrictive for insert to authenticated with check (not public.employee_direct_action_cutover(%s))',v_table,v_scope);
    execute format('create policy wizard_return_update on public.%I as restrictive for update to authenticated using (not public.employee_direct_action_cutover(%s)) with check (not public.employee_direct_action_cutover(%s))',v_table,v_scope,v_scope);
    execute format('create policy wizard_return_delete on public.%I as restrictive for delete to authenticated using (not public.employee_direct_action_cutover(%s))',v_table,v_scope);
  end loop;
end;
$$;

create or replace function public.post_employee_sales_return(p_request uuid, p_customer uuid, p_invoice uuid,
  p_date date, p_reason text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_owner boolean;
  v_invoice public.sales_transactions%rowtype;
  v_return public.sales_returns%rowtype;
  v_fingerprint text;
  v_number text;
begin
  select p.organization_id,p.role='owner' into v_org,v_owner from public.profiles p
  where p.id=v_actor and p.is_active is distinct from false;
  if v_org is null or not public.employee_direct_action_cutover(v_org)
    or not public.employee_sales_customer_allowed(v_org,'sales.return',p_customer) then
    raise exception 'Sales return access required' using errcode='42501';
  end if;
  if p_customer is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Customer and return items are required' using errcode='22023';
  end if;
  if length(btrim(p_reason))>500 then
    raise exception 'Return reason is too long' using errcode='22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'A return must contain between 1 and 500 items' using errcode='22023';
  end if;
  v_fingerprint := md5(jsonb_build_array(p_customer,p_invoice,p_date,nullif(btrim(p_reason),''),p_lines)::text);
  if p_request is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || p_request::text,0));
    select * into v_return from public.sales_returns where organization_id=v_org and request_key=p_request;
    if found then
      if v_return.created_by_profile_id is distinct from v_actor then raise exception 'Request id belongs to another actor' using errcode='42501'; end if;
      if v_return.request_fingerprint is distinct from v_fingerprint then
        raise exception 'Request id was already used for different return contents' using errcode='22023';
      end if;
      return jsonb_build_object('ok',true,'returnId',v_return.id,'returnNumber',v_return.return_number,'replayed',true);
    end if;
  end if;

  perform 1 from public.customers c where c.id=p_customer and c.organization_id=v_org and c.is_active is distinct from false;
  if not found then raise exception 'Customer is unavailable' using errcode='22023'; end if;
  if p_invoice is not null then
    select * into v_invoice from public.sales_transactions s where s.id=p_invoice and s.organization_id=v_org and s.customer_id=p_customer
      and s.status in ('paid','confirmed','partially_paid') for update;
    if not found or (not v_owner and v_invoice.created_by_profile_id is distinct from v_actor
      and not public.employee_sales_customer_allowed(v_org,'sales.view_all',p_customer)) then
      raise exception 'Invoice is unavailable for this return' using errcode='42501';
    end if;
  elsif not v_owner then
    raise exception 'Select a confirmed invoice for this return' using errcode='22023';
  end if;

  if exists (select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_price numeric,discount numeric,unit_mode text,batch_number text)
    left join public.products p on p.id=l.product_id and p.organization_id=v_org
    where p.id is null or l.quantity is null or l.quantity <= 0 or l.quantity::text in ('NaN','Infinity','-Infinity')
      or l.quantity <> round(l.quantity,3) or coalesce(l.unit_mode,'main') not in ('main','subunit')
      or (l.unit_mode='subunit' and coalesce(p.units_per_pack,0)<=0)
      or (l.unit_price is not null and (l.unit_price<0 or l.unit_price::text in ('NaN','Infinity','-Infinity')))
      or (l.discount is not null and (l.discount<0 or l.discount>l.unit_price or l.discount::text in ('NaN','Infinity','-Infinity')))
      or length(btrim(l.batch_number))>100) then
    raise exception 'A return item is invalid' using errcode='22023';
  end if;

  if p_invoice is not null and exists (
    with requested as (
      select l.product_id,sum(l.quantity * case when l.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_mode text)
      join public.products p on p.id=l.product_id group by l.product_id
    ), sold as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.sales_items i join public.products p on p.id=i.product_id where i.sales_transaction_id=p_invoice group by i.product_id
    ), returned as (
      select i.product_id,sum(i.quantity * case when i.unit_mode='subunit' then 1 else greatest(coalesce(p.units_per_pack,0),1) end) qty
      from public.sales_return_items i join public.sales_returns r on r.id=i.sales_return_id
      join public.products p on p.id=i.product_id where r.sales_transaction_id=p_invoice and r.organization_id=v_org
        and r.status='confirmed' group by i.product_id
    )
    select 1 from requested q left join sold s using(product_id) left join returned r using(product_id)
    where q.qty > coalesce(s.qty,0)-coalesce(r.qty,0)
  ) then raise exception 'Return quantity exceeds the remaining invoice quantity' using errcode='22023'; end if;

  v_number := public.next_invoice_number(v_org,'sales_return')::text;
  v_number := 'SRN-' || lpad(v_number,greatest(6,length(v_number)),'0');
  insert into public.sales_returns(organization_id,return_number,customer_id,sales_transaction_id,return_date,reason,status,
    created_by_profile_id,request_key,request_fingerprint)
  values(v_org,v_number,p_customer,p_invoice,p_date,nullif(btrim(p_reason),''),'confirmed',v_actor,p_request,v_fingerprint)
  returning * into v_return;
  insert into public.sales_return_items(sales_return_id,organization_id,product_id,quantity,unit_price,discount,unit_mode,batch_number,expiry_date)
  select v_return.id,v_org,l.product_id,l.quantity,l.unit_price,coalesce(l.discount,0),coalesce(l.unit_mode,'main'),l.batch_number,l.expiry_date
  from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity numeric,unit_price numeric,discount numeric,unit_mode text,batch_number text,expiry_date date);
  return jsonb_build_object('ok',true,'returnId',v_return.id,'returnNumber',v_return.return_number);
end;
$$;
revoke all on function public.post_employee_sales_return(uuid,uuid,uuid,date,text,jsonb) from public, anon;
grant execute on function public.post_employee_sales_return(uuid,uuid,uuid,date,text,jsonb) to authenticated;

do $migration$
declare v_definition text; v_before text;
begin
  v_definition := pg_get_functiondef('public.cancel_sales_return_atomic(uuid)'::regprocedure);
  if position('employee_sales_customer_allowed' in v_definition) = 0 then
  v_before := v_definition;
  v_definition := replace(v_definition,$old$if v_org is null or not public.sales_tool_allowed(v_org, 'returns') then$old$,
    $new$if v_org is null or not (case when public.employee_direct_action_cutover(v_org)
    then exists (select 1 from public.sales_returns r where r.id=p_return_id and r.organization_id=v_org
      and public.employee_sales_customer_allowed(v_org,'sales.return',r.customer_id)
      and (r.created_by_profile_id=v_actor or public.employee_direct_action_allowed(v_org,'ownership.manage')))
    else public.sales_tool_allowed(v_org,'returns') end) then$new$);
  if v_definition = v_before then raise exception 'Unrecognized return cancellation guard'; end if;
  execute v_definition;
  end if;

  v_definition := pg_get_functiondef('public.get_sales_return_request_status(text)'::regprocedure);
  if position('employee_sales_customer_allowed' in v_definition) = 0 then
  v_before := v_definition;
  v_definition := replace(v_definition,$old$  select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) into v_items$old$,$new$  if public.employee_direct_action_cutover(v_org)
    and not public.employee_sales_customer_allowed(v_org,'sales.return',v_ret.customer_id) then
    return jsonb_build_object('status','unknown');
  end if;
  select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) into v_items$new$);
  if v_definition = v_before then raise exception 'Unrecognized return status JSON'; end if;
  execute v_definition;
  end if;
end;
$migration$;

commit;
