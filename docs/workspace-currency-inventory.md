# Workspace currency inventory

The owner enters one multiplier for all recorded amounts. A shift is immediate and workspace-wide. Even a legacy account tagged with a different currency uses that multiplier on its recorded numeric values. No account quote or live rate is applied. This is a change to app records only. The app does not connect to or change a bank.

## Installation

Apply `src/lib/migrations/20270102_books_accounts.sql` through the Supabase SQL migration process on QA and then production. It installs functions and guards, revokes execution of the partial legacy RPC and performs no shift or data backfill. Requires the existing conversion, posting, transfers and historical-record migrations. Verify both functions exist without running a shift:

```sql
select to_regprocedure('public.workspace_books_totals(uuid)'),
       to_regprocedure('public.shift_workspace_books(uuid,uuid,text,numeric,text,bigint)');
```

The app will refuse previews and confirmation on a database without the matching RPCs. Existing different-currency accounts cannot accept new postings until a workspace shift aligns them. Never relabel them on read.

## Financial records

| Table | Monetary columns |
| --- | --- |
| payment_accounts | opening_balance |
| payment_account_transfers | amount |
| drawer_events | amount |
| products | default_selling_price, default_purchase_price, last_purchase_price |
| customer_product_prices | last_selling_price |
| customers, suppliers | credit_limit, outstanding_balance |
| sales_transactions | total_amount, discount_amount, tax_amount, cash_received, change_due, credit_limit_snapshot, account_amount |
| sales_items | selling_price, purchase_price_snapshot, discount |
| sales_orders | invoice_discount (flat only), cash_received, account_amount |
| sales_order_items, sales_return_items | unit_price, discount |
| purchase_transactions | total_amount, discount_amount, tax_amount, account_amount |
| purchase_items | purchase_price, selling_price |
| purchase_order_items, purchase_return_items | unit_price |
| customer_payments, supplier_payments | amount, account_amount |
| customer_payment_allocations, supplier_payment_allocations | amount |
| expenses, collections | amount, account_amount |
| sales_targets | target_value for revenue and collections |
| historical_records | total_amount and embedded total_amount, paid_amount, amount, discount_amount, tax_amount, unit_price and discount in payloads and lines |

Optional legacy sales and customer payment document amounts include subtotal, total, base_total, base_amount and fx_difference_base where present and writable. Non-null currency tags follow the workspace. Account and transfer exchange rates and legacy document FX rates reset to one. The old EUR-only invoice entry point redirects to sales.

## Counting rules

* Bank, Easypaisa, JazzCash, other and reserved cash accounts use payment_accounts, including disabled and archived accounts. The standard cash ledger derives from unassigned payments and transfers. Card, cash and other payment methods are labels. Salary is an expense category. No separate payroll or card-balance table was found in the repository.
* For a named account the ledger starts at opening_balance, adds receipts, deducts supplier payments, expenses and unpaid-by-split portions of purchases, and includes each transfer once on each side. The opening date excludes earlier movements. Account amounts and corresponding books amounts are separate persisted representations. They are never added together. Customer and supplier credit ledgers derive from invoices, payments, allocations and returns.
* Multiply each persisted monetary value once using PostgreSQL numeric and round to two decimals, ties away from zero. Positive amounts constrained above zero keep a minimum of 0.01. If control totals exceed the rounding tolerance the transaction rolls back. A reciprocal rate cannot restore lost fractions. Identifiers, quantities, tax rates, percentage discounts, days, timestamps, audit evidence, idempotency payloads and original backup files are unchanged.
* The synthetic test runs the SQL in PGlite with a stand-in for the installation-specific control totals dependency. Run `npm run test:books-currency`, `npm run test:payment-accounts` and `npm run test:payment-posting`.
