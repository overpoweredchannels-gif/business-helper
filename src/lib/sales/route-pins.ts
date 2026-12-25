import type { Customer, SalesRouteStop } from "@/lib/tradeos/types";

export function routePins(
  routeId: string,
  territoryId: string | null,
  stops: readonly Pick<SalesRouteStop, "route_id" | "customer_id">[],
  customers: readonly Pick<Customer, "id" | "customer_name" | "is_active" | "assigned_territory_id" | "assigned_salesman_id">[],
) {
  const ids = new Set(stops.filter(stop => stop.route_id === routeId).map(stop => stop.customer_id));
  return customers.filter(customer => territoryId && customer.assigned_territory_id === territoryId
    && customer.is_active !== false && ids.has(customer.id));
}

export function pinAssignment(pins: readonly { id: string }[], exclusions: readonly string[]) {
  const included = pins.filter(pin => !exclusions.includes(pin.id));
  return included.length === pins.length
    ? { assignment_scope: "route_all", customer_ids: [] }
    : { assignment_scope: "selected", customer_ids: included.map(pin => pin.id) };
}
