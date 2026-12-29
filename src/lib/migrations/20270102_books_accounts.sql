-- Apply once on each Supabase project before enabling shifts. DDL only.
-- A versioned RPC makes an unupgraded installation fail closed at preview.
begin;

-- Include each physical component separately. Mirrors are controls, never
-- summed into a second cash flow. Archived/disabled accounts participate.
create or replace function public.workspace_books_totals(p_organization_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare result jsonb; item jsonb; tbl text; col text;
begin
  result := public.books_conversion_control_totals(p_organization_id, false);
  if result is null or result = '{}'::jsonb then raise exception 'books.noTotals'; end if;
  for tbl,col in select * from (values
    ('payment_accounts','opening_balance'), ('payment_account_transfers','amount'),
    ('customer_payments','account_amount'), ('supplier_payments','account_amount'),
    ('expenses','account_amount'), ('collections','account_amount'),
    ('sales_orders','account_amount'), ('sales_transactions','account_amount'),
    ('purchase_transactions','account_amount'), ('historical_records','total_amount')
  ) as fields(t,c) loop
    execute format('select jsonb_build_object(''units'',count(%1$I),''total'',coalesce(sum(%1$I),0)::text)
                    from public.%2$I where organization_id=$1',col,tbl)
      into item using p_organization_id;
    result := result || jsonb_build_object(tbl||'.'||col,item);
  end loop;
  return result;
end $$;

-- Import payloads are read by the history UI alongside the typed header.
create or replace function public.shift_import_amounts(doc jsonb, rate numeric, target text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  foreach k in array array['total_amount','paid_amount','discount_amount','tax_amount','unit_price','discount','amount'] loop
    if doc->>k is not null then
      doc := jsonb_set(doc,array[k],to_jsonb(round((doc->>k)::numeric*rate,2)));
    end if;
  end loop;
  if doc ? 'currency' then doc := jsonb_set(doc,'{currency}',to_jsonb(target)); end if;
  if jsonb_typeof(doc->'lines')='array' then
    doc := jsonb_set(doc,'{lines}',coalesce((select jsonb_agg(public.shift_import_amounts(line,rate,target) order by n)
      from jsonb_array_elements(doc->'lines') with ordinality x(line,n)), '[]'::jsonb));
  end if;
  return doc;
end $$;

-- Serialize named postings, transfers and account creation against the org
-- lock, including direct RPC, employee, split and offline replay paths.
create or replace function public.guard_books_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare books text; code text; rate numeric;
begin
  if tg_table_name='payment_accounts' then
    code:=new.currency; rate:=1;
  elsif tg_table_name='payment_account_transfers' then
    code:=new.currency; rate:=new.exchange_rate;
  else
    if new.payment_account_id is null then return new; end if;
    code:=new.account_currency; rate:=new.exchange_rate;
  end if;
  select books_currency into books from public.organizations where id=new.organization_id for share;
  if books is null or code is distinct from books or rate is distinct from 1 then
    raise exception 'Use the current workspace currency' using errcode='22023';
  end if;
  return new;
end $$;
do $$
declare tbl text;
begin
  foreach tbl in array array['payment_accounts','payment_account_transfers','customer_payments',
    'supplier_payments','expenses','collections','sales_orders','sales_transactions','purchase_transactions'] loop
    execute format('drop trigger if exists guard_books_account on public.%I',tbl);
    execute format('create trigger guard_books_account before insert or update of %s on public.%I
      for each row execute function public.guard_books_account()',
      case tbl when 'payment_accounts' then 'currency,opening_balance'
        when 'payment_account_transfers' then 'currency,exchange_rate,amount'
        else 'payment_account_id,account_currency,account_amount,exchange_rate' end,tbl);
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.shift_workspace_books(p_organization_id uuid, p_actor_profile_id uuid, p_new_currency text, p_rate numeric, p_from text, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_from text;
  v_table text;
  v_column text;
  v_before jsonb;
  v_after jsonb;
  v_key text;
  v_event_id uuid;
  v_unmapped text;
BEGIN
  -- Migration presence: the function references the column dynamically
  -- here so a missing column raises the named error, not a raw 42703.
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'organizations'
       AND column_name = 'books_currency'
  ) THEN
    RAISE EXCEPTION 'books.migrationMissing';
  END IF;

  IF p_new_currency IS NULL OR p_new_currency NOT IN ('PKR','EUR','USD','GBP') THEN
    RAISE EXCEPTION 'books.currencyInvalid';
  END IF;

  IF p_rate IS NULL OR p_rate <= 0 OR p_rate > 999999.999999
     OR round(p_rate, 6) <> p_rate THEN
    RAISE EXCEPTION 'books.invalidRate';
  END IF;

  -- Lock the org row: serializes concurrent conversion attempts.
  SELECT books_currency INTO v_from
    FROM public.organizations
   WHERE id = p_organization_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'books.organizationNotFound';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
     WHERE id = p_actor_profile_id
       AND organization_id = p_organization_id
       AND role = 'owner'
       AND is_active IS DISTINCT FROM false
  ) THEN
    RAISE EXCEPTION 'books.forbidden' USING ERRCODE = '42501';
  END IF;

  -- Same-currency switch (also the double-submit guard: after a
  -- successful run the books currency HAS flipped, so a retried submit
  -- lands here and changes nothing).
  IF v_from = p_new_currency THEN
    RAISE EXCEPTION 'books.sameCurrency';
  END IF;

  -- Fail-closed schema guard: every numeric column on every in-scope
  -- table must be known — converted (money), known non-money, or a
  -- known foreign-layer column. Anything else aborts, named.
  SELECT c.table_name || '.' || c.column_name INTO v_unmapped
    FROM information_schema.columns c
   WHERE c.table_schema = 'public'
     AND c.data_type IN ('numeric','integer','bigint','smallint','real','double precision')
     AND (c.table_name, c.column_name) NOT IN (
       -- money columns (converted)
       ('products','default_selling_price'), ('products','default_purchase_price'),
       ('products','last_purchase_price'),
       ('customer_product_prices','last_selling_price'),
       ('customers','credit_limit'),
       ('customers','outstanding_balance'),
       ('suppliers','credit_limit'), ('suppliers','outstanding_balance'),
       ('sales_transactions','total_amount'), ('sales_transactions','discount_amount'),
       ('sales_transactions','tax_amount'), ('sales_transactions','cash_received'),
       ('sales_transactions','change_due'), ('sales_transactions','credit_limit_snapshot'),
       ('sales_items','selling_price'), ('sales_items','purchase_price_snapshot'),
       ('sales_items','discount'),
       ('sales_order_items','unit_price'), ('sales_order_items','discount'),
       ('sales_return_items','unit_price'), ('sales_return_items','discount'),
       ('purchase_transactions','total_amount'), ('purchase_transactions','discount_amount'),
       ('purchase_transactions','tax_amount'),
       ('purchase_items','purchase_price'), ('purchase_items','selling_price'),
       ('purchase_order_items','unit_price'),
       ('purchase_return_items','unit_price'),
       ('customer_payments','amount'),
       ('customer_payment_allocations','amount'),
       ('supplier_payments','amount'),
       ('supplier_payment_allocations','amount'),
       ('expenses','amount'),
       ('collections','amount'),
       ('sales_targets','target_value'),
       -- known non-money numerics (never converted)
       ('products','id'), ('products','units_per_pack'), ('products','current_stock'),
       ('products','minimum_stock_level'), ('products','reorder_level'),
       ('customers','credit_days'),
       ('customers','latitude'), ('customers','longitude'),
       ('suppliers','credit_days'),
       ('sales_transactions','tax_rate'), ('sales_transactions','credit_days_snapshot'),
       ('sales_items','quantity'), ('sales_items','bonus'),
       ('sales_items','inventory_bonus_main'),
       ('sales_order_items','quantity_ordered'), ('sales_order_items','quantity_delivered'),
       ('sales_order_items','bonus'),
       ('sales_return_items','quantity'),
       ('purchase_transactions','tax_rate'),
       ('purchase_items','quantity'),
       ('purchase_order_items','quantity_ordered'), ('purchase_order_items','quantity_received'),
       ('purchase_return_items','quantity'),
       -- legacy document values
       ('sales_transactions','subtotal'), ('sales_transactions','total'), ('sales_transactions','fx_rate'), ('sales_transactions','base_total'),
       ('customer_payments','fx_rate'), ('customer_payments','base_amount'),
       ('customer_payments','fx_difference_base'),
       -- account values handled in the account pass
       ('customer_payments','account_amount'), ('customer_payments','exchange_rate'),
       ('supplier_payments','account_amount'), ('supplier_payments','exchange_rate'),
       ('expenses','account_amount'), ('expenses','exchange_rate'),
       -- account movement (06E sale/purchase/collection/draft)
       ('sales_transactions','account_amount'), ('sales_transactions','exchange_rate'),
       ('purchase_transactions','account_amount'), ('purchase_transactions','exchange_rate'),
       ('collections','account_amount'), ('collections','exchange_rate'),
       ('sales_orders','account_amount'), ('sales_orders','exchange_rate'),
       -- sales_orders header money (converted below) + historical archive
       -- (converted alongside payloads)
       ('sales_orders','invoice_discount'), ('sales_orders','cash_received'),
       ('payment_accounts','opening_balance'), ('payment_accounts','display_order'),
       ('payment_account_transfers','amount'), ('payment_account_transfers','exchange_rate'),
       ('historical_records','total_amount')
     )
     AND c.table_name IN (
       'products','customer_product_prices','customers','suppliers',
       'sales_transactions','sales_items','sales_order_items','sales_return_items',
       'purchase_transactions','purchase_items','purchase_order_items',
       'purchase_return_items','customer_payments','customer_payment_allocations',
       'supplier_payments','supplier_payment_allocations','expenses','collections',
       'sales_targets','sales_orders','historical_records','payment_accounts','payment_account_transfers'
     )
   LIMIT 1;
  IF v_unmapped IS NOT NULL THEN
    RAISE EXCEPTION 'books.unmappedColumn:%', v_unmapped;
  END IF;

  if v_from is distinct from p_from or p_revision is distinct from
       (select count(*) from public.currency_conversion_events where organization_id=p_organization_id) then
    raise exception 'books.stalePreview';
  end if;

  v_before := public.workspace_books_totals(p_organization_id);

  UPDATE public.products
     SET default_selling_price = round(default_selling_price * p_rate, 2),
         default_purchase_price = round(default_purchase_price * p_rate, 2),
         last_purchase_price = round(last_purchase_price * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.customer_product_prices
     SET last_selling_price = round(last_selling_price * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.customers
     SET credit_limit = round(credit_limit * p_rate, 2),
         outstanding_balance = round(outstanding_balance * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.suppliers
     SET credit_limit = round(credit_limit * p_rate, 2),
         outstanding_balance = round(outstanding_balance * p_rate, 2)
   WHERE organization_id = p_organization_id;

    UPDATE public.sales_transactions
       SET total_amount = round(total_amount * p_rate, 2),
           discount_amount = round(discount_amount * p_rate, 2),
           tax_amount = round(tax_amount * p_rate, 2),
           cash_received = round(cash_received * p_rate, 2),
           change_due = round(change_due * p_rate, 2),
           credit_limit_snapshot = round(credit_limit_snapshot * p_rate, 2)
     WHERE organization_id = p_organization_id;
    UPDATE public.sales_items
       SET selling_price = round(selling_price * p_rate, 2),
           purchase_price_snapshot = round(purchase_price_snapshot * p_rate, 2),
           discount = round(discount * p_rate, 2)
     WHERE organization_id = p_organization_id;
    UPDATE public.customer_payments
       SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
     WHERE organization_id = p_organization_id;
    UPDATE public.customer_payment_allocations
       SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
     WHERE organization_id = p_organization_id;

  UPDATE public.sales_order_items i
     SET unit_price = round(i.unit_price * p_rate, 2),
         discount = round(i.discount * p_rate, 2)
    FROM public.sales_orders o
   WHERE i.sales_order_id = o.id AND o.organization_id = p_organization_id;

  UPDATE public.sales_return_items
     SET unit_price = round(unit_price * p_rate, 2),
         discount = round(discount * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.purchase_transactions
     SET total_amount = round(total_amount * p_rate, 2),
         discount_amount = round(discount_amount * p_rate, 2),
         tax_amount = round(tax_amount * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.purchase_items
     SET purchase_price = round(purchase_price * p_rate, 2),
         selling_price = round(selling_price * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.purchase_order_items i
     SET unit_price = round(i.unit_price * p_rate, 2)
    FROM public.purchase_orders o
   WHERE i.purchase_order_id = o.id AND o.organization_id = p_organization_id;

  UPDATE public.purchase_return_items
     SET unit_price = round(unit_price * p_rate, 2)
   WHERE organization_id = p_organization_id;

  UPDATE public.supplier_payments
     SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
   WHERE organization_id = p_organization_id;

  UPDATE public.supplier_payment_allocations
     SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
   WHERE organization_id = p_organization_id;

  UPDATE public.expenses
     SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
   WHERE organization_id = p_organization_id;

  UPDATE public.collections
     SET amount = greatest(round(amount * p_rate, 2), CASE WHEN amount > 0 THEN 0.01 ELSE 0 END)
   WHERE organization_id = p_organization_id;

  -- Sales targets are currency-denominated only for revenue/collections
  -- metrics; order/customer/product targets are counts and stay put.
  UPDATE public.sales_targets
     SET target_value = round(target_value * p_rate, 2)
   WHERE organization_id = p_organization_id
     AND metric IN ('revenue', 'collections');

  -- Sales order headers: flat discount + cash tender convert with their
  -- items (percent discount is a rate, never converted). Guarded dynamic
  -- because the columns arrived in a later migration.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'sales_orders'
       AND column_name = 'cash_received'
  ) THEN
    EXECUTE 'UPDATE public.sales_orders
                SET invoice_discount = CASE WHEN invoice_discount_type = ''flat''
                      THEN round(invoice_discount * $2, 2) ELSE invoice_discount END,
                    cash_received = round(cash_received * $2, 2)
              WHERE organization_id = $1'
      USING p_organization_id, p_rate;
  END IF;

  -- DEF-002: drawer cash amounts are books-currency; convert them too
  -- (table may not exist in every environment — dynamic, guarded).
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'drawer_events'
       AND column_name = 'amount'
  ) THEN
    EXECUTE 'UPDATE public.drawer_events
                SET amount = round(amount * $2, 2)
              WHERE organization_id = $1 AND amount IS NOT NULL'
      USING p_organization_id, p_rate;
  END IF;

  -- ---------------------------------------------------------------------
  -- Reconcile, then flip, then audit. Any failure above this comment or
  -- in the check below rolls the whole transaction back.
  -- ---------------------------------------------------------------------

  -- Flip inside the same transaction before the account checks run.
  -- No other connection sees the new denomination before reconciliation.
  update public.organizations set books_currency=p_new_currency where id=p_organization_id;
  update public.payment_accounts
    set currency=p_new_currency, opening_balance=round(opening_balance*p_rate,2)
    where organization_id=p_organization_id;
  update public.payment_account_transfers
    set currency=p_new_currency, exchange_rate=1, amount=greatest(round(amount*p_rate,2),0.01)
    where organization_id=p_organization_id;

  -- Convert each recorded ledger movement once, including legacy wallets.
  -- Do not multiply by an old quote or by an already shifted invoice.
  foreach v_table in array array['customer_payments','supplier_payments','expenses',
    'collections','sales_orders','sales_transactions','purchase_transactions'] loop
    execute format('update public.%I set account_currency=$2, exchange_rate=1,
      account_amount=greatest(round(account_amount*$3,2),0.01)
      where organization_id=$1 and payment_account_id is not null',v_table)
      using p_organization_id,p_new_currency,p_rate;
  end loop;
  update public.historical_records
    set total_amount=round(total_amount*p_rate,2),
        payload=public.shift_import_amounts(payload,p_rate,p_new_currency)
    where organization_id=p_organization_id;

  -- Optional legacy document columns. Ordinary rows remain untagged.
  for v_table,v_column in select table_name,column_name from information_schema.columns
    where table_schema='public' and table_name in ('sales_transactions','sales_items','customer_payments')
      and column_name in ('currency','base_total','base_amount','fx_difference_base','fx_rate','total','subtotal')
      and is_generated='NEVER' loop
    execute format('update public.%I set %I=%s where organization_id=$1 and %I is not null',
      v_table,v_column,case v_column when 'currency' then '$2' when 'fx_rate' then '1'
       else format('round(%I*$3,2)',v_column) end,v_column)
      using p_organization_id,p_new_currency,p_rate;
  end loop;

  v_after := public.workspace_books_totals(p_organization_id);

  FOR v_key IN SELECT jsonb_object_keys(v_before) LOOP
    IF (v_after -> v_key ->> 'units') is distinct from (v_before -> v_key ->> 'units')
       OR (v_before -> v_key ->> 'total') is null OR (v_after -> v_key ->> 'total') is null
       OR abs((v_after -> v_key ->> 'total')::numeric
           - (v_before -> v_key ->> 'total')::numeric * p_rate)
       > 0.005 * (v_before -> v_key ->> 'units')::numeric + 0.01 THEN
      RAISE EXCEPTION 'books.reconciliationFailed:%', v_key;
    END IF;
  END LOOP;



  INSERT INTO public.currency_conversion_events (
    organization_id, actor_profile_id, from_currency, to_currency, rate,
    control_totals_before, control_totals_after
  ) VALUES (
    p_organization_id, p_actor_profile_id, v_from, p_new_currency, p_rate,
    v_before, v_after
  )
  RETURNING id INTO v_event_id;

  INSERT INTO public.audit_logs (
    organization_id, actor_profile_id, action, entity_type, entity_id,
    entity_label, description, new_values
  ) VALUES (
    p_organization_id, p_actor_profile_id, 'books_currency_converted',
    'organization', p_organization_id, p_new_currency,
    'Books currency converted from ' || v_from || ' to ' || p_new_currency
      || ' at rate ' || p_rate::text,
    jsonb_build_object('event_id', v_event_id, 'from_currency', v_from,
                       'to_currency', p_new_currency, 'rate', p_rate)
  );

  RETURN jsonb_build_object(
    'id', v_event_id,
    'organizationId', p_organization_id,
    'actorProfileId', p_actor_profile_id,
    'fromCurrency', v_from,
    'toCurrency', p_new_currency,
    'rate', p_rate,
    'controlTotalsBefore', v_before,
    'controlTotalsAfter', v_after
  );
END;
$function$;


revoke execute on function public.convert_organization_books_currency(uuid,uuid,text,numeric) from public,anon,authenticated,service_role;
revoke execute on function public.shift_workspace_books(uuid,uuid,text,numeric,text,bigint),
  public.workspace_books_totals(uuid), public.shift_import_amounts(jsonb,numeric,text), public.guard_books_account()
  from public,anon,authenticated;
grant execute on function public.shift_workspace_books(uuid,uuid,text,numeric,text,bigint),
  public.workspace_books_totals(uuid) to service_role;
notify pgrst,'reload schema';
commit;
