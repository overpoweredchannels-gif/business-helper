# Employee permissions activation

PR 36 stays in draft while live checks are outstanding. The preview can use an isolated database and deployment. Production requires UMAIR’s separate approval for the exact SQL and activation window.

## Preflight and SQL order

1. Record the reviewed build commit, current application flag, enrolled organizations, employee grant revisions, and each client's outstanding offline requests. Reconcile or export outstanding work before the switch. The pilot restricts recovery of old expense requests whose stored rows have no creator.
2. Verify the existing permission, access editor and assignment migrations are already installed. The relevant files are `20261213_employee_action_permissions.sql`, `20261224_customer_assignment_reads.sql`, `20261225_employee_assignment_selection.sql`, and `20261225_employee_access_wizard.sql`. Also check the deployed atomic sales and purchases, invoice numbering, return cancellation, purchase request status, and return and expense request status functions against the migration anchors. Compare definitions in an isolated copy first. Never reapply a non-repeatable migration merely because the file appears in this list.
3. Keep the application flag unset, and apply the following files in order to the isolated database. In production, perform this step only with separate approval. Each file is under `src/lib/migrations`. An anchor error aborts that file. Resolve the deployed definition mismatch before proceeding.

   1. `20261226_employee_action_route_cutover.sql`
   2. `20261227_employee_action_sales_cutover.sql`
   3. `20261228_employee_action_purchase_returns.sql`
   4. `20261229_employee_create_approvals.sql`
   5. `20261230_employee_browser_write_guards.sql`

4. Leave `employee_action_cutover_orgs` empty while preparing grants. In an approved admin session, inspect `employee_legacy_grant_candidates` for each organization and employee. Compare each candidate with the current explicit ticks and the wizard. The candidate view covers known legacy mappings. Review remaining permissions in the wizard with the owner and preserve the employee's assigned scope. Collections stay as configured. Save each reviewed set and verify it through `read_employee_action_access`. The optional `apply_reviewed_legacy_employee_grants` RPC takes the current revision and selected candidate action IDs and leaves existing wizard grants in place. A stale revision needs a fresh review.

## Switch and verification

1. Deploy the reviewed build with the flag unset. Confirm the owner and Hamza can still sign in on web and desktop and that there are no stranded offline requests.
2. Rehearse the switch on an isolated deployment with synthetic transactions. The app flag is deployment-wide and the database switch is per organization. Production activation requires reviewed grants for **every** organization served by the flagged deployment, or an isolated deployment serving only the enrolled organization. Do the two switch changes with employee writes paused. In the authorized SQL session insert only the approved organization IDs into `public.employee_action_cutover_orgs` and set the server environment variable `EMPLOYEE_ACTION_CUTOVER=1`. Redeploy the web server and enable the same server-side setting for the desktop backend where it serves local API calls. Restart the running clients and verify the pinned build and settings before resuming writes.
3. Sign in as owner and Hamza (CH1711) on web and desktop. Compare the owner directory, card and Hamza’s My Route territory, assigned route, and assigned customer names. Verify Customer Credit returns the two assigned customers and that attendance, leave, notifications, and sign-out still work.
4. Verify Hamza’s granted and denied paths against a reviewed checklist. Test one assigned and one unassigned customer in sales and pricing. Test salesman draft creation, draft visibility, visit submission, and POS. Test both auto-approval and approval-first in the isolated build. Confirm the owner sees one pending request, a retry does not create another, approval writes exactly once, rejection does not post, and stock, invoices, and ledger entries reflect only posted records.
5. Test purchase and sales returns, cancel and replay, purchase/expense/customer/supplier queue recovery after disconnect, and create approval for products, territories and routes. Confirm a resolved request is not retried as a new write. Exercise the equivalent raw browser and offline calls with missing grants. Compare the live owner and Hamza screens to the checklist using approved fixtures. Capture logs and IDs without CNIC or session data.

## Rollback

Pause writes and keep queued data. Unset `EMPLOYEE_ACTION_CUTOVER` and deploy the prior enforcement mode. Remove the matching organization IDs from `employee_action_cutover_orgs` in the same window. Leave schema, grant records, approvals and posted transactions in place. Reconcile pending approval and offline request IDs with the owner before retrying or reopening writes. Verify sign-in and scoped customer views again.
