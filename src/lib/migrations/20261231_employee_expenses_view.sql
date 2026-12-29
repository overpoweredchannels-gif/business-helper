-- Access wizard menu detail: expenses.view is its own tick, separate from
-- expenses.create. Until now a wizard employee could only read expenses
-- they created themselves (and only with expenses.create). Granting
-- expenses.view must let them read the organization's expenses, matching
-- what the Expenses menu shows them.
-- Requires 20261226_employee_action_route_cutover.sql and
-- 20261230_employee_browser_write_guards.sql. Idempotent: safe to re-run.
-- Production SQL: run only with the owner's named approval.
begin;

drop policy if exists wizard_expense_read on public.expenses;
create policy wizard_expense_read on public.expenses as restrictive for select to authenticated using (
  not public.employee_direct_action_cutover(organization_id)
  or public.employee_direct_action_allowed(organization_id,'ownership.manage')
  or public.employee_direct_action_allowed(organization_id,'expenses.view')
  or (created_by_profile_id=auth.uid() and public.employee_direct_action_allowed(organization_id,'expenses.create'))
);

commit;
