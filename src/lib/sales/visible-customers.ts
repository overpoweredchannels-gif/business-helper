// Assigned-customer scoping for the main app Customers section.
//
// Mirrors the server assignment scope in salesman-workspace-service.ts
// (loadSalesmanAssignmentScope): direct assignments
// (customers.assigned_salesman_id) win; when an employee has no direct
// assignments, their assigned route's stop customers are the scope; an
// assigned territory then filters the candidates to that territory.
// The owner sees every customer. A non-owner without an employee
// record sees none (fail closed while identity loads).

export type ScopedCustomer = {
  id: string;
  assigned_salesman_id?: string | null;
  assigned_territory_id?: string | null;
};

export function visibleCustomersForActor<T extends ScopedCustomer>(input: {
  isOwner: boolean;
  employeeId: string | null;
  assignedTerritoryId: string | null;
  routeCustomerIds: string[];
  customers: T[];
}): T[] {
  if (input.isOwner) return input.customers;
  if (!input.employeeId) return [];

  const directIds = new Set(
    input.customers
      .filter((customer) => customer.assigned_salesman_id === input.employeeId)
      .map((customer) => customer.id),
  );
  const candidateIds =
    directIds.size > 0 ? directIds : new Set(input.routeCustomerIds);

  return input.customers.filter((customer) => {
    if (!candidateIds.has(customer.id)) return false;
    if (!input.assignedTerritoryId) return true;
    return customer.assigned_territory_id === input.assignedTerritoryId;
  });
}

// Sell/POS picker list: the actor's visible customers, active only,
// with the Walk-in customer always available for cash sales even when
// it is not assigned to the employee. For the owner the visible list
// already contains Walk-in, so the order is unchanged.
export function pickerCustomersFromVisible<
  T extends ScopedCustomer & { customer_name?: string | null; is_active?: boolean | null },
>(input: { visibleCustomers: T[]; allCustomers: T[]; walkInCustomerName: string }): T[] {
  const active = input.visibleCustomers.filter((customer) => customer.is_active !== false);
  if (active.some((customer) => customer.customer_name === input.walkInCustomerName)) {
    return active;
  }
  const walkIn = input.allCustomers.find(
    (customer) =>
      customer.customer_name === input.walkInCustomerName && customer.is_active !== false,
  );
  return walkIn ? [walkIn, ...active] : active;
}
