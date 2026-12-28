# Employee permissions activation

PR 36 stays in draft while live checks are outstanding. The preview can use an isolated database and deployment. Production requires UMAIR’s separate approval for the exact SQL and activation window.

With cutover enabled, wizard grants determine business navigation, Sales tabs and the default workspace. Personal tools remain available. Stock adjustment and opening stock require the explicit `inventory.adjust` action for employees, with no legacy backfill. An owner retains inventory access. An approval-first product starts at zero stock. An authorized employee can add stock after the product is approved.

The pilot accepts multiple saved accounts for paid purchases and POS sales, including their approval-first paths. Expenses use one account. The salesman account picker is select-only and returns masked identifiers without balances. Paid single-account sales write the selected account on both the invoice and its settlement.

At submission the pilot stores the validated account, native amount, currency and exchange rate alongside the original replay payload. Approval rechecks that the same account is enabled, unarchived and in the organization, then uses that snapshot without re-rating against current books settings. A failed approval leaves the request pending and posts nothing. Replaying a confirmed request returns its original posting, including if the account was subsequently archived.

## Preflight and SQL order

1. Record the reviewed build commit, current application flag, enrolled organizations, employee grant revisions, and each client's outstanding offline requests. Reconcile or export outstanding work before the switch. The pilot restricts recovery of old expense requests whose stored rows have no creator.
2. Verify the existing permission, access editor and assignment migrations are already installed. The relevant files are `20261213_employee_action_permissions.sql`, `20261224_customer_assignment_reads.sql`, `20261225_employee_assignment_selection.sql`, and `20261225_employee_access_wizard.sql`. Verify the deployed atomic sales and purchases, invoice numbering, return cancellation, purchase request status, and return and expense request status functions against the migration anchors. Compare definitions in an isolated copy first. Never reapply a non-repeatable migration merely because the file appears in this list.

   Complete the Business Settings payment sequence before the Employees cutover files:

   | Business Settings migration | Required result |
   | --- | --- |
   | 1 · `20261223_payment_accounts.sql` | Organization-scoped account catalog. |
   | 2 · `20261224_payment_posting_foundation.sql` | Account columns, tenant FKs and posting guards on settlements and expenses. Requires 1. |
   | 3 · `20261224_payment_account_rpcs.sql` | Account-aware Business Settings settlement RPCs. Requires 2. |
   | 4 · `20261224_sale_purchase_collection_accounts.sql` | Account columns and guards on sale drafts, sales, purchases and collections. Requires 2 and follows 3 in the release order. |

   `20261227_employee_action_sales_cutover.sql` uses 2 for customer settlements and 4 for drafts and invoices. `20261229_employee_create_approvals.sql` uses 2 for expenses and 4 for purchases. Neither calls the RPCs from 3, but both follow the complete 2–4 sequence. If the Business Settings payment migrations are rolled back, named-account live verification stays blocked. The automated rehearsal executes migration files 1–4 against synthetic schemas in PGlite before the cutover SQL.
3. Keep the application flag unset, and apply the following files in order to the isolated database. In production, perform this step only with separate approval. Each file is under `src/lib/migrations`. An anchor error aborts that file. Resolve the deployed definition mismatch before proceeding.

   1. `20261226_employee_action_route_cutover.sql`
   2. `20261227_employee_action_sales_cutover.sql`
   3. `20261228_employee_action_purchase_returns.sql`
   4. `20261229_employee_create_approvals.sql`
   5. `20261230_employee_browser_write_guards.sql`
   6. `20261231_employee_inventory_adjustment.sql`

4. Leave `employee_action_cutover_orgs` empty while preparing grants. In an approved admin session, inspect `employee_legacy_grant_candidates` for each organization and employee. Compare each candidate with the current explicit ticks and the wizard. The candidate view covers known legacy mappings. Review remaining permissions in the wizard with the owner and preserve the employee's assigned scope. Collections stay as configured. Save each reviewed set and verify it through `read_employee_action_access`. The optional `apply_reviewed_legacy_employee_grants` RPC takes the current revision and selected candidate action IDs and leaves existing wizard grants in place. A stale revision needs a fresh review.

Run these read-only checks in the isolated database after the six files. Run any production SQL only after UMAIR's named approval.

```sql
begin transaction read only;
select signature, to_regprocedure(signature) is not null as installed
from (values
  ('public.current_employee_action_grant(uuid,text)'),
  ('public.create_sales_invoice_atomic(uuid,jsonb)'),
  ('public.create_sales_invoice_with_parts(uuid,jsonb)'),
  ('public.create_purchase_with_parts(uuid,uuid,jsonb)'),
  ('public.invoice_payment_parts(uuid,jsonb,boolean)'),
  ('public.post_employee_sales_return(uuid,uuid,uuid,date,text,jsonb)'),
  ('public.post_employee_purchase_return(uuid,uuid,uuid,date,text,jsonb)'),
  ('public.cancel_purchase_return_atomic(uuid)'),
  ('public.get_purchase_return_request_status(text)'),
  ('public.get_purchase_request_status(text)'),
  ('public.get_expense_request_status(text)'),
  ('public.review_employee_create_request(uuid,uuid,boolean)'),
  ('public.request_browser_create_approval(uuid,text,uuid,jsonb)'),
  ('public.approve_employee_sale_request(uuid,numeric)'),
  ('public.adjust_inventory(uuid,uuid,numeric,text,text,date,uuid)')
) as required(signature);

select c.relname, c.relrowsecurity as rls_enabled,
  has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') as any_authenticated_write
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in (
  'employee_action_grants', 'employee_action_cutover_orgs',
  'employee_sale_approval_requests', 'employee_create_requests'
)
order by c.relname;

select count(*) as enrolled_before_activation
from public.employee_action_cutover_orgs;

select exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'payment_accounts'
    and column_name = 'include_in_payment_messages'
) as payment_accounts_owner_projection_ready;

select table_name, data_type
from information_schema.columns
where table_schema = 'public' and column_name = 'split_tender'
  and table_name in ('sales_transactions','sales_orders','purchase_transactions')
order by table_name;

select p.proname,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as employee_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('split_sale_tender','split_purchase_tender');

select pg_get_functiondef(to_regprocedure('public.has_inventory_permission(uuid)')) as legacy_inventory_guard;
rollback;
```

Expect 15 installed RPCs, four RLS-enabled tables with no authenticated writes, zero enrolled organizations, three JSONB split columns and a ready Payment Accounts owner projection. After 20261229, either old RPC must have no execute privilege for authenticated or service roles. The legacy inventory guard after 20270102 matches owners through either `profiles.id` or `auth_user_id`. The Payment Accounts schema comes from `20261223_payment_accounts.sql`, independent of the cutover.

## Switch and verification

1. Deploy the reviewed build with the flag unset. Confirm the owner and Hamza can still sign in on web and desktop and that there are no stranded offline requests.
2. Rehearse the switch on an isolated deployment with synthetic transactions. The app flag is deployment-wide and the database switch is per organization. Production activation requires reviewed grants for **every** organization served by the flagged deployment, or an isolated deployment serving only the enrolled organization. Do the two switch changes with employee writes paused. In the authorized SQL session insert only the approved organization IDs into `public.employee_action_cutover_orgs` and set the server environment variable `EMPLOYEE_ACTION_CUTOVER=1`. Redeploy the web server and enable the same server-side setting for the desktop backend where it serves local API calls. Restart the running clients and verify the pinned build and settings before resuming writes.
3. Sign in as owner and Hamza (CH1711) on web and desktop. Compare the owner directory, card and Hamza’s My Route territory, assigned route, and assigned customer names. Verify Customer Credit returns the two assigned customers and that attendance, leave, notifications, and sign-out still work.
   In the isolated copy, open Hamza’s Area & routes card with KHARIAN CHOWK assigned and the `lalmusa` route. Confirm the conflict shows. Confirm which territory is intended with the owner. To retain the route, select its matching territory and save. To retain KHARIAN CHOWK, remove the conflicting route or select one in KHARIAN CHOWK and save. Review the selected customers before confirming. Compare the owner directory and card with Hamza’s My Route after reload, and verify saved customer pins in each area. A second employee in the same territory must retain their own customers.
4. Verify Hamza’s granted and denied paths against a reviewed checklist. Test one assigned and one unassigned customer in sales and pricing. Test salesman draft creation, draft visibility, visit submission, and POS. Test both auto-approval and approval-first in the isolated build. Confirm the owner sees one pending request, a retry does not create another, approval writes exactly once, rejection does not post, and stock, invoices, and ledger entries reflect only posted records.
5. Test purchase and sales returns, cancel and replay, purchase/expense/customer/supplier queue recovery after disconnect, and create approval for products, territories and routes. Confirm a resolved request is not retried as a new write. Exercise the equivalent raw browser and offline calls with missing grants. Compare the live owner and Hamza screens to the checklist using approved fixtures. Capture logs and IDs without CNIC or session data.
6. Check both a granted and denied employee for the business sidebar, Sales tabs and the default landing. Try opening stock and a standalone stock adjustment with and without `inventory.adjust` on both clients. Test a named-account purchase, expense, salesman draft and approval-first POS sale using two test accounts. Replay the same request and approval, and verify the selected account, currency, native amount and rate on the persisted payment record and the account ledger. For POS and paid purchases, repeat with two saved accounts, then try a changed replay, a one-cent mismatch, a foreign account and an account archived after selection. Each invalid submission must post nothing. Test that the rate captured at submission survives approval even if books settings have changed.

For a lost response on the product, purchase-order or expense form, retry the same submission with the form still open. If the client was reloaded before the response, reconcile the original request with the owner before recreating it. Persisted offline requests retain their keys across restarts.

## Rollback

Pause writes and keep queued data. Unset `EMPLOYEE_ACTION_CUTOVER` and deploy the prior enforcement mode. Remove the matching organization IDs from `employee_action_cutover_orgs` in the same window. Leave schema, grant records, approvals and posted transactions in place. Reconcile pending approval and offline request IDs with the owner before retrying or reopening writes. Verify sign-in and scoped customer views again.

The enrollment statement for an approved organization is `insert into public.employee_action_cutover_orgs (organization_id) values ('<approved-org-uuid>'::uuid);`. The matching rollback statement is `delete from public.employee_action_cutover_orgs where organization_id = '<approved-org-uuid>'::uuid;`. Substitute the ID from the approved rollout record and verify the resulting enrollment list before resuming writes.

## Customer and supplier settlement splits

`20270101_atomic_split_settlements.sql` requires the Business Settings account catalog, posting foundation, and account-aware settlement RPCs (1–3 above). If included in an Employees rollout, install it after the six Employees files while the switch is off. It requires a separate review before production execution. Existing settlement edits and offline single payments keep their current entry points.

New splits commit as one transaction. Every line keeps its own payment ID, account, books amount, native amount, exchange rate, and invoice allocations. A replay returns the original receipt. The browser keeps the pending request key across reload and requires the same inputs to retry. A split needs an online connection. Without the new RPC, saving a split shows an explicit error.

History edits one part at a time. For new atomic splits, edits preserve the original amount and party so the full books total remains intact. The account and native fields load from the saved record, and a missing account requires a deliberate replacement. Editing the total, reallocating amounts between parts, and voiding a whole split as one operation need a reviewed correction workflow. Historical independent rows have no reliable split membership and receive no backfill. This settlement path does not change the separate single-account contract for POS sales, salesman drafts, purchases, or expenses.

## POS and paid-purchase invoice splits

The invoice and ordered tender parts share one request key. The form uses the Business Settings account list and a separate built-in Cash option. The database validates the exact invoice total and locks the selected accounts before commit. Draft approval uses the stored parts and rate. The POS and purchase backend use versioned RPC names so a database missing this release refuses the request without recording a single-tender invoice.

The staged 20261226, 20261227 and 20261229 files contain the validator, write RPCs and history fields. 20261226 and 20261229 assume the previous Employees versions were never installed on the target; if they were installed, prepare a reviewed forward migration. 20261227 is an idempotent completion variant: re-running it after a partial application keeps existing split_tender columns, employee_sale_approval_requests and write_sale_payment_parts, creates missing objects such as employee_sales_customer_allowed (required by 20261230), and skips RPC definitions that were already transformed. `20270102_inventory_permission_owner.sql` on main repairs legacy owner detection and leaves enrolled employee inventory enforcement to 20261231. Verify its deployed definition separately. The 20261229 file revokes the old two-step RPCs, whose sale writer could delete unrelated payments. Pause writes before that file is applied. Update old clients before reopening writes, since an old client can create an invoice before attempting either retired RPC.

On desktop the identity-scoped SQLite sale/purchase queues and Sync Issues are included in the daily backup under %APPDATA%/Aankh/backups with 30-day retention. Configure the absolute AANKH_OFFLINE_BACKUP_ROOT on a protected secondary or synchronized volume for a separate daily copy. A local copy cannot protect against losing that volume. Either daily copy can omit work entered after the last successful snapshot. Use Backup → Restore Backup File on the original organization/account, review the pre-restore safety copy, and reconcile original request IDs before creating replacements. Web stores the pending invoice and parts in that browser profile and syncs after reconnect. Clearing site storage removes unsynced browser entries. Open Multiple payment online once per device and signed-in identity to load its masked account catalog for offline entry. An account disabled while offline is rejected at posting and the queue retains the failed request for review.

For historical recovery, first run a read-only comparison on an isolated deployed snapshot: join sales transactions to customer payment allocations and supplier transactions to supplier payment allocations by organization and invoice ID. Group the non-voided rows with the old split-tender notes, compare their counts and allocation sums to the invoice total, and inspect reported invoices with zero split rows against the original receipts. For suspected unrelated deletes, compare the customer payment IDs to a point-in-time copy. Do not infer a payment account from the amount alone.

The proposed repair is a reviewed, per-invoice SQL transaction: lock the exact organization and invoice ID, assert its expected current balances and allocations, add only verified missing payment IDs and allocations, and reverse only verified duplicate rows by explicit ID. Compare the resulting account totals with the original receipt before committing. There is no generic repair statement safe to run before matching individual receipts and backups.
