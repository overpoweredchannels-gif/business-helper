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
