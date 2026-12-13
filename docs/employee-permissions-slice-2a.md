# Employee permissions, Slice 2a

The action registry is in `src/lib/identity/permission-actions.ts`. Stable IDs identify operations. Complete Owner Access selects only the delegable actions in the feature. Owner-only actions and intrinsic employee rights are excluded from that selection.

`src/lib/migrations/20261213_employee_action_permissions.sql` is the exact proposed migration. It creates empty grants and shadow observation tables. It uses a composite tenant foreign key for grants and revokes API client privileges on both tables. The server's service role can read grants and insert observations. Grant management and production execution require separate work and approval.

## Shadow comparison

`EMPLOYEE_PERMISSION_SHADOW=1` is the explicit server opt-in for an environment with the schema installed. With the flag unset, observation callbacks do no work. Existing handlers enforce the legacy decision in both modes. The flag schedules comparisons after the response. The proposed engine uses the authenticated actor's owner determination and, for everyone else, the active employee row and explicit grants. Failed lookups and missing or invalid scope settings fail closed for enforcement and are marked ambiguous in observations.

Each observation records a static route template, method, action ID, tenant ID, employee ID when available, decision pair, and reason code. Request bodies, URL parameters, credentials, names, and CNICs stay outside the log. Review the manifest's `shadow_actions` entries for the wired methods.

These comparisons cover the specified authorization boundaries. A sale draft that passes the current create flow is compared with the customer restriction that the legacy service used. A draft rejected at the initial Sales-tool gate may lack a verified customer scope. Sales list observations compare the current organization-wide customer range, even for employee-owned sales rows. Collection create observations compare the legacy gate and effective own/all attribution, while the current downstream customer and visit checks continue separately. Approval mode is grant metadata. Posting, approval execution, endpoint-wide customer filtering, and database enforcement remain cutover work.

## Reconciliation and clean cut

Run the report against an approved offline snapshot with `npx tsx scripts/report-employee-permissions.ts <snapshot.json>`. The snapshot contains two arrays:

- `employees` contains `organization_id`, `employee_id`, and `granted_sections` (the explicit existing ticks).
- `observations` contains `organization_id`, `employee_id` (nullable), `action_id`, `route`, `method`, `legacy_allowed`, `proposed_allowed` (nullable for ambiguous outcomes), and `reason`.

The report groups observed gains, losses, and ambiguous decisions by employee. It keeps unmapped tick counts and known tick candidates separate from observed results. Observations without a linked employee are counted separately. Results reflect the recorded requests, so an empty report does not establish access parity for unused actions.

| Explicit tick | Candidate actions for owner review |
| --- | --- |
| `sales:invoice` | `sales.create`, with explicit customer scope and approval mode |
| `sales:history`, `sales:invoices` | `sales.view_own`, with explicit customer scope |
| `sales:orders`, broad `sales` | Review create and own-view individually |
| `sales:returns` | `sales.return`, with explicit customer scope |
| `purchases`, `customers`, `products`, `suppliers`, `expenses` | Review the listed operations individually |

`sales:configured` means the individual Sales ticks are the candidates. Other or unclear ticks require manual review. Any eventual carry-forward must originate from an explicit existing tick and receive owner confirmation for the mapped action and its required settings. Role bundles and legacy booleans supply zero candidate grants. Collections opens with zero grants. The migration and the report perform zero backfill.

Direct Supabase or RPC calls, alternate Sales/POS/invoice and sync paths, customer update/delete/assignment, individual route and territory mutations, duty-device and location uploads, password changes, and sensitive owner operations are outside shadow coverage. The registry includes intrinsic Notifications access. Its existing endpoint runs inside the desktop app and is outside the shadow coverage to preserve that local path. The registry does not itself enable those operations.
