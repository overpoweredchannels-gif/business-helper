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
  // route_all would also grant stops added after the owner reviewed the list.
  const omitted = new Set(exclusions);
  return { assignment_scope: "selected", customer_ids: pins.filter(pin => !omitted.has(pin.id)).map(pin => pin.id) };
}
