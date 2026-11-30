-- Employee Settings hub, slice 3 (30 Nov 2026): employee cash collections.
--
-- WHY A NEW TABLE (do not "reuse" public.collections — checked 1 Dec 2026):
-- a collection row is money collected FROM A CUSTOMER against their credit
-- balance. Approving one runs process_collection_decision, which creates a
-- customer_payments row, allocates it against the customer's unpaid CREDIT
-- invoices and DECREASES customers.outstanding_balance. An employee cash
-- collection is the opposite flow: the customer already paid the cash sale
-- in full, and the cash is sitting with the employee until the owner
-- receives it from them. Recording it in collections would either corrupt
-- the credit engine (via the approve RPC) or double-count the cash in the
-- manager collections totals (as a direct "approved" insert). So the
-- handover events live here, one row per cash receipt, and the per-sale
-- state (collected / remaining / settled) is derived by summing them.
--
-- The remainder-to-credit choice (owner moves a short-payment remainder
-- into the customer's credit balance) bumps customers.outstanding_balance
-- with the same plain update the credit-sale approval uses. That creates a
-- stored-vs-derived difference the reconcile report will list (there is no
-- backing credit invoice for the remainder); the collection row records
-- remainder_action = 'credit' + remainder_amount so a future receivable
-- document can be built from it. Claude's review will weigh in.
--
-- RUN: additive only (CREATE TABLE + indexes + RLS). Safe to run any time;
-- the slice-3 API returns an honest JSON 500 until it exists.
-- This file is NOT run by the slice-3 build; run it in Supabase SQL first.

create table if not exists public.employee_cash_collections (
  id uuid not null default gen_random_uuid() primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  sales_transaction_id uuid not null references public.sales_transactions(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  sale_total numeric(12,2) not null,
  amount_collected numeric(12,2) not null,
  remainder_amount numeric(12,2) not null default 0,
  remainder_action text,
  collected_by_profile_id uuid references public.profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  check (amount_collected > 0),
  check (remainder_amount >= 0),
  check (remainder_action is null or remainder_action in ('credit', 'pending'))
);

create index if not exists employee_cash_collections_org_employee_idx
  on public.employee_cash_collections (organization_id, employee_id);
create index if not exists employee_cash_collections_org_sale_idx
  on public.employee_cash_collections (organization_id, sales_transaction_id);
create index if not exists employee_cash_collections_org_customer_idx
  on public.employee_cash_collections (organization_id, customer_id);

-- RLS: org-scoped, same pattern as customer_visits / sales_targets
-- (production_phase5c_fsm_core.sql). The API uses the service role, which
-- bypasses RLS; these policies only govern direct authenticated access.
alter table public.employee_cash_collections enable row level security;
drop policy if exists employee_cash_collections_select_org on public.employee_cash_collections;
create policy employee_cash_collections_select_org on public.employee_cash_collections
  for select using (organization_id = current_org_id());
drop policy if exists employee_cash_collections_insert_org on public.employee_cash_collections;
create policy employee_cash_collections_insert_org on public.employee_cash_collections
  for insert with check (organization_id = current_org_id());
drop policy if exists employee_cash_collections_update_org on public.employee_cash_collections;
create policy employee_cash_collections_update_org on public.employee_cash_collections
  for update using (organization_id = current_org_id());
drop policy if exists employee_cash_collections_delete_org on public.employee_cash_collections;
create policy employee_cash_collections_delete_org on public.employee_cash_collections
  for delete using (organization_id = current_org_id());
