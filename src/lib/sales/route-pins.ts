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

/** True when a map pin falls inside the territory's saved radius. */
export function withinTerritoryRadius(
  area: { centerLat: number; centerLng: number; radiusKm: number },
  lat: number,
  lng: number,
) {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat - area.centerLat);
  const dLng = toRad(lng - area.centerLng);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(area.centerLat)) * Math.cos(toRad(lat)) * Math.sin(dLng / 2) ** 2;
  const distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return distanceKm <= area.radiusKm;
}
