type NamedTerritory = { id: string; name: string };

export function effectiveEmployeeTerritory<T extends NamedTerritory>(assigned: T | null | undefined, route: NamedTerritory | null | undefined) {
  return assigned ?? route ?? null;
}

export function resolveDirectoryTerritories(
  employees: readonly { id: string; assigned_territory_id: string | null; assigned_route_id: string | null; customer_assignment_mode?: string | null }[],
  territories: readonly NamedTerritory[],
  routes: readonly { id: string; territory_id: string | null; assigned_salesman_id: string | null; is_active: boolean }[],
) {
  const territoriesById = new Map(territories.map(row => [row.id, row]));
  const routesById = new Map(routes.map(row => [row.id, row]));
  const legacyRoutes = new Map<string, (typeof routes)[number] | null>();
  for (const route of routes) {
    if (route.is_active && route.assigned_salesman_id) {
      const id = route.assigned_salesman_id;
      legacyRoutes.set(id, legacyRoutes.has(id) ? null : route);
    }
  }
  return new Map(employees.map(employee => {
    const route = employee.assigned_route_id ? routesById.get(employee.assigned_route_id)
      : employee.customer_assignment_mode ? null : legacyRoutes.get(employee.id);
    const territory = effectiveEmployeeTerritory(
      territoriesById.get(employee.assigned_territory_id ?? ""), territoriesById.get(route?.territory_id ?? ""),
    );
    return [employee.id, territory];
  }));
}

export function assignmentRepairOptions(territoryId: string, route: { territory_id: string | null } | undefined, routeTerritory: NamedTerritory | undefined) {
  const mismatch = Boolean(route && route.territory_id !== territoryId);
  return { mismatch, matchingTerritory: mismatch && routeTerritory?.id === route?.territory_id ? routeTerritory : undefined };
}
