"use client";

import { pinAssignment, routePins } from "@/lib/sales/route-pins";
import { useEffect, useState } from "react";
import { SalesRoute, SalesRouteStop, Customer, Employee, Territory } from "@/lib/tradeos/types";
import { buildMultiStopNavigationUrl, getMapProvider } from "@/lib/maps/map-provider";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readApiResponse, readJsonBody } from "@/lib/tradeos/safe-json";
import RouteMapBuilder, { RouteMapStop } from "@/components/fsm/RouteMapBuilder";
import { useRegional } from "@/components/regional/RegionalProvider";

const inputStyle: React.CSSProperties = {
  padding: "0.5rem 0.75rem",
  border: "1px solid #d1d5db",
  borderRadius: "0.375rem",
  fontSize: "0.875rem",
  background: "#fff",
  color: "#111827",
};

const buttonStyle: React.CSSProperties = {
  padding: "0.5rem 1rem",
  background: "#111827",
  color: "#fff",
  border: "none",
  borderRadius: "0.375rem",
  fontSize: "0.875rem",
  cursor: "pointer",
};

const smallButtonStyle: React.CSSProperties = {
  padding: "0.375rem 0.75rem",
  fontSize: "0.75rem",
  cursor: "pointer",
};

interface StopDraft {
  customerId: string;
  label: string;
  address: string;
  latitude: string;
  longitude: string;
}

const emptyStopDraft: StopDraft = {
  customerId: "",
  label: "",
  address: "",
  latitude: "",
  longitude: "",
};

export default function RoutesManager() {
  const { t } = useRegional();
  const [routes, setRoutes] = useState<SalesRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [territoryId, setTerritoryId] = useState("");
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [routeStops, setRouteStops] = useState<RouteMapStop[]>([]);
  const [salesmen, setSalesmen] = useState<Employee[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [frequency, setFrequency] = useState<"daily" | "weekly" | "monthly">("daily");
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [isOwner, setIsOwner] = useState(true);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);
  const [mapRouteId, setMapRouteId] = useState<string | null>(null);
  const [stops, setStops] = useState<SalesRouteStop[]>([]);
  const [draft, setDraft] = useState<StopDraft>({ ...emptyStopDraft });
  const [loadingStops, setLoadingStops] = useState(false);
  const [employeeDraft, setEmployeeDraft] = useState<string | null>(null);
  const [directoryReady, setDirectoryReady] = useState(false);
  const [selectedRouteCustomerIds, setSelectedRouteCustomerIds] = useState<string[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [savingRouteCustomers, setSavingRouteCustomers] = useState(false);
  const [excluded, setExcluded] = useState<string[] | null>(null);
  const [loadedRoute, setLoadedRoute] = useState<string | null>(null);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [navigationStops, setNavigationStops] = useState<SalesRouteStop[]>([]);
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const load = async () => {
    setLoading(true);
    setDirectoryReady(false);
    try {
      const [routeRes, territoryRes, employeeRes, customerRes] = await Promise.all([
        cloudFetch("/api/routes"),
        cloudFetch("/api/territories"),
        cloudFetch("/api/identity/employees"),
        cloudFetch("/api/customers"),
      ]);
      // Parse and apply each response independently: previously all four
      // bodies were parsed before any state was set, so one failing request
      // (e.g. employees) silently discarded the routes and territories too
      // and the page sat on "No routes yet." until a manual Refresh.
      const routeData = (await readJsonBody(routeRes)) ?? {};
      const territoryData = (await readJsonBody(territoryRes)) ?? {};
      const employeeData = (await readJsonBody(employeeRes)) ?? {};
      const customerData = (await readJsonBody(customerRes)) ?? {};
      if (routeRes.status === 403) {
        setIsOwner(false);
        setMessage({ type: "error", text: routeData.error || t('fsm.routes.accessDenied') });
        return;
      }
      const loadedRoutes: SalesRoute[] = routeRes.ok && Array.isArray(routeData.routes) ? routeData.routes : [];
      if (routeRes.ok && Array.isArray(routeData.routes)) {
        setRoutes(loadedRoutes);
      } else {
        setMessage({ type: "error", text: routeData.error || `${t('fsm.routes.loadRoutesFailed')} (HTTP ${routeRes.status})` });
      }
      if (territoryRes.ok && Array.isArray(territoryData.territories)) {
        setTerritories(territoryData.territories);
      }
      if (employeeRes.ok && Array.isArray(employeeData.employees)) {
        setSalesmen(employeeData.employees);
      }
      if (customerRes.ok && Array.isArray(customerData.customers)) {
        setCustomers(customerData.customers);
      }
      const failedDependency = [
        [territoryRes, territoryData, "territories"],
        [employeeRes, employeeData, "employees"],
        [customerRes, customerData, "customers"],
      ] as const;
      const failed = failedDependency.find(([response, data, key]) => !response.ok || !Array.isArray(data[key]));
      if (routeRes.ok && Array.isArray(routeData.routes) && !failed) {
        setDirectoryReady(true);
        setEmployeeDraft(null);
        setExcluded(null);
      }
      if (routeRes.ok && failed) {
        const [response, data] = failed;
        setMessage({ type: "error", text: data.error || `${t('tracking.networkError')} (HTTP ${response.status})` });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!name.trim()) {
      setMessage({ type: "error", text: t('fsm.routes.routeNameRequired') });
      return;
    }
    if (!territoryId) {
      setMessage({ type: "error", text: t('fsm.routes.selectTerritoryFirst') });
      return;
    }
    setCreating(true);
    try {
      const res = await cloudFetch("/api/routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          territory_id: territoryId || null,
          route_frequency: frequency,
          description: routeStops.length > 0
            ? `${routeStops.length} map-planned stop${routeStops.length > 1 ? "s" : ""}.`
            : null,
        }),
      });
      const data = await readApiResponse(res, t('fsm.routes.createFailed'));
      if (data.route) {
        const customerSync = await cloudFetch(`/api/routes/${data.route.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "sync_customers", customer_ids: draftIds }),
        });
        await readApiResponse(customerSync, t('fsm.routes.saveCustomersFailed'));
        // Batch-persist any stops planned on the map.
        const plannedStopIds: string[] = [];
        if (routeStops.length > 0) {
          for (const stop of routeStops) {
            const stopResponse = await cloudFetch(`/api/routes/${data.route.id}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "add_stop",
                customer_id: stop.customerId ?? null,
                label: stop.label,
                address: stop.address,
                latitude: stop.latitude,
                longitude: stop.longitude,
              }),
            });
            const stopData = await readApiResponse(stopResponse, t('fsm.routes.addStopFailed'));
            if (!stopData.stop) throw new Error(t('fsm.routes.addStopFailed'));
            plannedStopIds.push(String(stopData.stop.id));
          }
          const savedRouteResponse = await cloudFetch(`/api/routes/${data.route.id}`);
          const savedRouteData = await readApiResponse(savedRouteResponse, t('fsm.routes.loadStopsFailed'));
          if (!Array.isArray(savedRouteData.stops)) throw new Error(t('fsm.routes.loadStopsFailed'));
          const remainingStopIds = savedRouteData.stops.map((stop: SalesRouteStop) => String(stop.id)).filter((id: string) => !plannedStopIds.includes(id));
          const reorderResponse = await cloudFetch(`/api/routes/${data.route.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "reorder", ordered_stop_ids: [...plannedStopIds, ...remainingStopIds] }),
          });
          const reorderData = await readApiResponse(reorderResponse, t('fsm.routes.reorderStopsFailed'));
          if (!Array.isArray(reorderData.stops)) throw new Error(t('fsm.routes.reorderStopsFailed'));
        }
        const taggedCount = routeStops.filter((stop) => stop.customerId).length;
        setMessage({ type: "ok", text: t('fsm.routes.routeCreated').replace('{name}', name.trim()).replace('{customers}', String(draftIds.length)).replace('{mapped}', String(taggedCount)) });
        setName("");
        setTerritoryId("");
        setRouteStops([]);
        setDraftIds([]);
        load();
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.createFailed') });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    } finally {
      setCreating(false);
    }
  };

  const selectedTerritory = territories.find((t) => t.id === territoryId) ?? null;
  const selectedTerritoryCustomers = customers.filter((customer) => customer.is_active !== false && customer.assigned_territory_id === territoryId);
  const territoryArea =
    selectedTerritory && selectedTerritory.center_lat != null && selectedTerritory.center_lng != null
      ? {
          centerLat: selectedTerritory.center_lat,
          centerLng: selectedTerritory.center_lng,
          radiusKm: Number(selectedTerritory.radius_km ?? 3),
        }
      : null;

  const handleAddStop = (stop: RouteMapStop) => {
    setRouteStops((prev) => [...prev, stop]);
    if (stop.customerId) {
      const customerId = stop.customerId;
      setDraftIds((current) => current.includes(customerId) ? current : [...current, customerId]);
    }

  };

  const handleRemoveStop = (key: string) => {
    const id = routeStops.find(stop => stop.key === key)?.customerId;
    if (id) setDraftIds(current => current.filter(value => value !== id));
    setRouteStops((prev) => prev.filter((s) => s.key !== key));
  };

  const handleReorderStop = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= routeStops.length) return;
    setRouteStops((prev) => {
      const next = [...prev];
      const [moving] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moving);
      return next;
    });
  };

  const loadStops = async (routeId: string) => {
    setLoadingStops(true);
    setLoadedRoute(null);
    setStops([]);
    setSelectedRouteCustomerIds([]);
    try {
      const res = await cloudFetch(`/api/routes/${routeId}`);
      const data = await readApiResponse(res, t('fsm.routes.loadStopsFailed'));
      if (Array.isArray(data.stops) && data.stops.every((stop: SalesRouteStop) => stop.route_id === routeId)) {
        setLoadedRoute(routeId);
        setStops(data.stops);
        setSelectedRouteCustomerIds(data.stops.filter((stop: SalesRouteStop) => stop.customer_id).map((stop: SalesRouteStop) => String(stop.customer_id)));
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.loadStopsFailed') });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    } finally {
      setLoadingStops(false);
    }
  };

  const saveRouteCustomers = async (route: SalesRoute) => {
    setSavingRouteCustomers(true);
    try {
      const response = await cloudFetch(`/api/routes/${route.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_customers", customer_ids: selectedRouteCustomerIds }),
      });
      const result = await readApiResponse(response, t('fsm.routes.saveCustomersFailed'));
      if (Array.isArray(result.stops)) setStops(result.stops);
      setMessage({ type: "ok", text: t('fsm.routes.customersSaved').replace('{customers}', String(selectedRouteCustomerIds.length)).replace('{route}', route.name) });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : t('fsm.routes.saveCustomersFailed') });
    } finally {
      setSavingRouteCustomers(false);
    }
  };

  const toggleRoute = async (routeId: string) => {
    if (expandedRouteId === routeId) {
      setExpandedRouteId(null);
      setStops([]);
      return;
    }
    setEmployeeDraft(null);
    setExcluded(null);
    setExpandedRouteId(routeId);
    setDraft({ ...emptyStopDraft });
    await loadStops(routeId);
  };

  const setDraftField = (key: keyof StopDraft, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  // Keep the expanded route and the assignment checklist stable during stop writes.
  const writeStop = async (write: () => Promise<void>) => {
    setSavingRouteCustomers(true);
    try {
      await write();
    } finally {
      setSavingRouteCustomers(false);
    }
  };

  const addStop = async (routeId: string) => {
    const lat = parseFloat(draft.latitude);
    const lng = parseFloat(draft.longitude);
    const hasCoords = draft.latitude.trim() !== "" || draft.longitude.trim() !== "";
    if (hasCoords && (!Number.isFinite(lat) || !Number.isFinite(lng))) {
      setMessage({ type: "error", text: t('fsm.routes.latLngValid') });
      return;
    }
    if (!draft.customerId && !draft.label.trim()) {
      setMessage({ type: "error", text: t('fsm.routes.chooseCustomerOrLabel') });
      return;
    }
    try {
      const res = await cloudFetch(`/api/routes/${routeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_stop",
          customer_id: draft.customerId || null,
          label: draft.label.trim() || null,
          address: draft.address.trim() || null,
          latitude: Number.isFinite(lat) ? lat : null,
          longitude: Number.isFinite(lng) ? lng : null,
        }),
      });
      const data = await readApiResponse(res, t('fsm.routes.addStopFailed'));
      if (data.stop) {
        setMessage({ type: "ok", text: t('fsm.routes.stopAdded') });
        setDraft({ ...emptyStopDraft });
        await loadStops(routeId);
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.addStopFailed') });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    }
  };

  const removeStop = async (routeId: string, stopId: string) => {
    if (!window.confirm(t('fsm.routes.confirmRemoveStop'))) return;
    try {
      const res = await cloudFetch(`/api/routes/${routeId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop_id: stopId }),
      });
      const data = await readApiResponse(res, t('fsm.routes.removeStopFailed'));
      if (data.success) {
        setMessage({ type: "ok", text: t('fsm.routes.stopRemoved') });
        if (Array.isArray(data.stops)) {
          setStops(data.stops);
          const removed = stops.find(stop => stop.id === stopId);
          if (removed?.customer_id) setSelectedRouteCustomerIds(ids => ids.filter(id => id !== removed.customer_id));
        }
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.removeStopFailed') });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    }
  };

  const moveStop = async (routeId: string, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;
    const reordered = [...stops];
    const [moving] = reordered.splice(index, 1);
    reordered.splice(target, 0, moving);
    setStops(reordered);
    try {
      const res = await cloudFetch(`/api/routes/${routeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reorder",
          ordered_stop_ids: reordered.map((stop) => stop.id),
        }),
      });
      const data = await readApiResponse(res, t('fsm.routes.reorderStopsFailed'));
      if (Array.isArray(data.stops)) {
        setStops(data.stops);
        setMessage({ type: "ok", text: t('fsm.routes.stopOrderUpdated') });
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.reorderStopsFailed') });
        await loadStops(routeId);
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
      await loadStops(routeId);
    }
  };

  const activeRoute = routes.find(route => route.id === expandedRouteId);
  const employee = employeeDraft ?? activeRoute?.assigned_salesman_id ?? "";
  const pins = activeRoute ? routePins(activeRoute.id, activeRoute.territory_id, stops, customers) : [];
  const assignee = salesmen.find(person => person.id === employee);
  const savedMode = assignee?.customer_assignment_mode;
  // PR #36 resolves selected and route_all from current direct assignments.
  // Only route_only and legacy employees without direct assignments inherit every stop.
  const inheritsRoute = savedMode === "route_only" || (!savedMode &&
    !customers.some(customer => customer.is_active && customer.assigned_salesman_id === employee));
  const omitted = excluded ?? (employee && employee === activeRoute?.assigned_salesman_id && !inheritsRoute
    ? pins.filter(pin => pin.assigned_salesman_id !== employee).map(pin => pin.id)
    : []);
  const savedCustomerIds = new Set(stops.flatMap(stop => stop.customer_id ? [stop.customer_id] : []));
  const membershipDirty = savedCustomerIds.size !== selectedRouteCustomerIds.length ||
    selectedRouteCustomerIds.some(id => !savedCustomerIds.has(id));
  const assignmentBlocked = !directoryReady || loading || loadingStops || assigning || savingRouteCustomers ||
    !activeRoute?.territory_id || loadedRoute !== activeRoute.id || membershipDirty ||
    (employee ? !assignee : !activeRoute.assigned_salesman_id);

  const assignSalesman = async (route: SalesRoute, employeeId: string) => {
    if (assignmentBlocked || route.id !== loadedRoute) return;
    const routeId = route.id;
    const previousEmployeeId = route.assigned_salesman_id ?? "";
    try {
      const targetEmployeeId = employeeId || previousEmployeeId;
      if (!targetEmployeeId) {
        setMessage({ type: "ok", text: t('fsm.routes.routeAlreadyUnassigned') });
        return;
      }
      setAssigning(true);
      const res = await cloudFetch(`/api/identity/employees/${targetEmployeeId}/assignment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          territory_id: route.territory_id,
          route_id: employeeId ? routeId : null,
          ...(employeeId ? pinAssignment(pins, omitted) : { assignment_scope: "route_only", customer_ids: [] }),
        }),
      });
      const data = await readApiResponse(res, t('fsm.routes.assignSalesmanFailed'));
      if (data.ok) {
        setMessage({ type: "ok", text: employeeId ? t('fsm.routes.employeeAssigned').replace('{count}', String(data.customer_ids?.length ?? 0)) : t('fsm.routes.employeeRemoved') });
        await load();
      } else {
        setMessage({ type: "error", text: data.error || t('fsm.routes.assignSalesmanFailed') });
      }
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('tracking.networkError') });
    } finally {
      setAssigning(false);
    }
  };

  const customerLabel = (customerId: string | null): string | null => {
    if (!customerId) return null;
    const customer = customers.find((c) => c.id === customerId);
    return customer
      ? customer.customer_name + (customer.shop_name ? ` (${customer.shop_name})` : "")
      : null;
  };

  const navigateRoute = async (routeId: string) => {
    // Toggle the embedded map: clicking again collapses it.
    if (mapRouteId === routeId) {
      setMapRouteId(null);
      return;
    }
    // Stops are only in state after expanding the route; fetch them fresh so
    // "Navigate Route" works straight from the list without expanding first.
    let routeStopsForNav: SalesRouteStop[];
    try {
      const res = await cloudFetch(`/api/routes/${routeId}`);
      const data = await readApiResponse(res, t('fsm.routes.loadStopsFailed'));
      routeStopsForNav = Array.isArray(data.stops) ? data.stops : [];
      setNavigationStops(routeStopsForNav);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : t('fsm.routes.loadStopsFailed') });
      return;
    }
    const coords = routeStopsForNav.filter(
      (stop) =>
        stop.latitude != null && stop.longitude != null && Number.isFinite(stop.latitude),
    );
    if (coords.length === 0) {
      setMessage({
        type: "error",
        text: t('fsm.routes.routeNoCoords'),
      });
      return;
    }
    setMapRouteId(routeId);
  };

  const routeEmbedUrl = (): string => {
    const coords = navigationStops.filter(
      (stop) =>
        stop.latitude != null && stop.longitude != null && Number.isFinite(stop.latitude),
    );
    if (coords.length === 0) return "";
    const provider = getMapProvider();
    const first = coords[0];
    const label =
      first.label ?? customerLabel(first.customer_id) ?? routes.find((r) => r.id === mapRouteId)?.name ?? t('fsm.routes.routeFallback');
    return provider.buildEmbedMapUrl(
      { latitude: first.latitude!, longitude: first.longitude! },
      label,
    );
  };

  const buildRouteDirectionsUrl = (): string => {
    const coords = navigationStops.filter(
      (stop) =>
        stop.latitude != null && stop.longitude != null && Number.isFinite(stop.latitude),
    );
    if (coords.length === 0) return "";
    return buildMultiStopNavigationUrl(
      coords.map((stop) => ({
        customerId: stop.customer_id ?? "",
        label: stop.label ?? customerLabel(stop.customer_id) ?? "Stop",
        location: { latitude: stop.latitude!, longitude: stop.longitude! },
      })),
    );
  };

  const navigateStop = (stop: SalesRouteStop) => {
    if (stop.latitude == null || stop.longitude == null) {
      setMessage({ type: "error", text: t('fsm.routes.stopNoCoords') });
      return;
    }
    const provider = getMapProvider();
    const url = provider.buildDirectionsUrl({
      destinationLabel: stop.label ?? customerLabel(stop.customer_id) ?? "Stop",
      destination: { latitude: stop.latitude, longitude: stop.longitude },
      address: stop.address,
    });
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  const salesmanName = (employeeId: string | null | undefined): string => {
    if (!employeeId) return "";
    const employee = salesmen.find((s) => s.id === employeeId);
    return employee ? employee.full_name : "";
  };

  return (
    <div className="operations-section py-4">
      <div className="operations-toolbar">
        <div>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 600, margin: "0" }}>{t('fsm.routes.title')}</h2>
          <p style={{ fontSize: "0.875rem", color: "var(--color-muted-foreground)", margin: "0.25rem 0 0" }}>
            {t('fsm.routes.subtitle')}
          </p>
        </div>
        <button style={smallButtonStyle} disabled={loading || loadingStops || assigning || savingRouteCustomers}
          onClick={() => { void load(); if (expandedRouteId) void loadStops(expandedRouteId); }}>
          {t('fsm.routes.refresh')}
        </button>
      </div>

      {message && (
        <p
          style={{
            fontSize: "0.875rem",
            margin: "0.75rem 0",
            color: message.type === "ok" ? "#166534" : "#dc2626",
          }}
        >
          {message.text}
        </p>
      )}

      {isOwner && (
        <div
          style={{
            border: "1px solid #e5e7eb",
            borderRadius: "0.5rem",
            padding: "1rem",
            margin: "1rem 0",
            display: "grid",
            gap: "0.625rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            alignItems: "end",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "#374151" }}>{t('fsm.routes.territory')}</label>
            <select style={inputStyle} value={territoryId} onChange={(e) => { setTerritoryId(e.target.value); setDraftIds([]); setRouteStops([]); }}>
              <option value="">{t('fsm.routes.selectTerritory')}</option>
              {territories.map((territory) => (
                <option key={territory.id} value={territory.id}>
                  {territory.name}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "#374151" }}>{t('fsm.routes.routeName')}</label>
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gulberg Morning" />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <label style={{ fontSize: "0.75rem", color: "#374151" }}>{t('fsm.routes.frequency')}</label>
            <select style={inputStyle} value={frequency} onChange={(e) => setFrequency(e.target.value as "daily" | "weekly" | "monthly")}>
              <option value="daily">{t('fsm.routes.freqDaily')}</option>
              <option value="weekly">{t('fsm.routes.freqWeekly')}</option>
              <option value="monthly">{t('fsm.routes.freqMonthly')}</option>
            </select>
          </div>
          <button style={buttonStyle} disabled={creating} onClick={create}>
            {t('fsm.routes.addRoute')}
          </button>

          {territoryId && (
            <div style={{ gridColumn: "1 / -1" }}>
              <div style={{ border: "1px solid #e5e7eb", borderRadius: "0.375rem", padding: "0.75rem", marginBottom: "0.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
                  <div><strong style={{ fontSize: "0.82rem" }}>{t('fsm.routes.routeCustomers')}</strong><div style={{ fontSize: "0.7rem", color: "#6b7280" }}>{t('fsm.routes.onlyTerritoryCustomers')}</div></div>
                  <input style={{ ...inputStyle, minWidth: "220px" }} value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder={t('fsm.routes.searchTerritoryCustomers')} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.4rem", maxHeight: "220px", overflowY: "auto" }}>
                  {selectedTerritoryCustomers.filter((customer) => !customerSearch.trim() || [customer.customer_name, customer.shop_name, customer.area].some((value) => String(value ?? "").toLowerCase().includes(customerSearch.trim().toLowerCase()))).map((customer) => (
                    <label key={customer.id} style={{ display: "flex", gap: "0.45rem", padding: "0.45rem", border: "1px solid #e5e7eb", borderRadius: "0.35rem", fontSize: "0.76rem" }}>
                      <input type="checkbox" checked={draftIds.includes(customer.id)} onChange={(event) => {
                        setDraftIds((current) => event.target.checked ? [...new Set([...current, customer.id])] : current.filter((id) => id !== customer.id));
                        if (!event.target.checked) setRouteStops((current) => current.filter((stop) => stop.customerId !== customer.id));
                      }} />
                      <span><strong>{customer.customer_name}</strong>{customer.shop_name ? ` · ${customer.shop_name}` : ""}<br /><span style={{ color: "#6b7280" }}>{customer.area ?? customer.city ?? "No area"}</span></span>
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: "0.75rem", color: "#374151", marginBottom: "0.25rem" }}>
                {t('fsm.routes.mapHint')}
                {territoryArea ? t('fsm.routes.territoryAreaNote') : t('fsm.routes.noMapAreaNote')}
              </div>
              <RouteMapBuilder
                key={territoryId}
                onCreateCustomer={async input => {
                  const response = await cloudFetch("/api/customers", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...input, assigned_territory_id: territoryId }),
                  });
                  const result = await readApiResponse(response, "Unable to create customer.");
                  if (!result.customer?.id) throw new Error("Unable to create customer.");
                  const customer = { ...input, ...result.customer, assigned_territory_id: territoryId };
                  setCustomers(current => [...current.filter(item => item.id !== customer.id), customer]);
                  return customer;
                }}
                territoryArea={territoryArea}
                customers={customers.filter(customer => customer.is_active !== false &&
                  (!customer.assigned_territory_id || customer.assigned_territory_id === territoryId))}
                onJoinTerritory={async customerId => {
                  const response = await cloudFetch(`/api/territories/${territoryId}/customers`, {
                    method: "PATCH", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ add_customer_id: customerId }),
                  });
                  await readApiResponse(response, "Unable to add customer to territory.");
                  setCustomers(current => current.map(customer => customer.id === customerId
                    ? { ...customer, assigned_territory_id: territoryId } : customer));
                }}
                stops={routeStops}
                onAddStop={handleAddStop}
                onRemoveStop={handleRemoveStop}
                onReorder={handleReorderStop}
              />
              {routeStops.length > 0 && (
                <p style={{ fontSize: "0.8rem", color: "#166534", marginTop: "0.5rem" }}>
                  {t('fsm.routes.stopsPlanned').replace('{count}', String(routeStops.length)).replace('{addRoute}', t('fsm.routes.addRoute'))}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {loading && routes.length === 0 ? (
        <p style={{ fontSize: "0.875rem", color: "#6b7280" }}>{t('fsm.routes.loadingRoutes')}</p>
      ) : routes.length === 0 ? (
        <p style={{ fontSize: "0.875rem", color: "#6b7280" }}>{t('fsm.routes.noRoutes')}</p>
      ) : (
        <div className="operations-card overflow-hidden rounded-xl border border-border bg-card">
          {routes.map((route, index) => (
            <div key={route.id}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.75rem 1rem",
                  borderTop: index === 0 ? "none" : "1px solid #e5e7eb",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 500, fontSize: "0.875rem" }}>{route.name}</div>
                  <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                    {route.route_frequency === 'daily' ? t('fsm.routes.freqDailyRoute') : route.route_frequency === 'weekly' ? t('fsm.routes.freqWeeklyRoute') : route.route_frequency === 'monthly' ? t('fsm.routes.freqMonthlyRoute') : `${route.route_frequency} route`}
                    {route.territory_id ? ` · Territory: ${territories.find((t) => t.id === route.territory_id)?.name ?? "assigned"}` : ""}
                    {salesmanName(route.assigned_salesman_id) ? ` · Assigned: ${salesmanName(route.assigned_salesman_id)}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <button style={smallButtonStyle} onClick={() => navigateRoute(route.id)}>
                    {t('fsm.routes.navigateRoute')}
                  </button>
                  <button style={smallButtonStyle} disabled={loadingStops || assigning || savingRouteCustomers} onClick={() => toggleRoute(route.id)}>
                    {expandedRouteId === route.id ? t('fsm.routes.closeStops') : t('fsm.routes.manageStops')}
                  </button>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      background: route.is_active ? "#dcfce7" : "#f3f4f6",
                      color: route.is_active ? "#166534" : "#6b7280",
                      borderRadius: "999px",
                      padding: "0.125rem 0.5rem",
                    }}
                  >
                    {route.is_active ? t('products.active') : t('products.inactive')}
                  </span>
                </div>
              </div>

              {mapRouteId === route.id && (
                <div style={{ borderTop: "1px solid #e5e7eb", padding: "1rem", background: "#fafafa" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}>
                    <h4 style={{ fontSize: "0.875rem", fontWeight: 600, margin: 0 }}>{t('fsm.routes.routeMap')}</h4>
                    {buildRouteDirectionsUrl() && (
                      <button
                        style={{ ...smallButtonStyle, marginLeft: "auto" }}
                        onClick={() => {
                          const url = buildRouteDirectionsUrl();
                          if (url) window.open(url, "_blank", "noopener,noreferrer");
                        }}
                      >
                        Open in Google Maps
                      </button>
                    )}
                  </div>
                  <RouteMapBuilder readOnly stops={navigationStops.flatMap(stop =>
                    stop.latitude == null || stop.longitude == null ? [] : [{
                      key: stop.id, latitude: stop.latitude, longitude: stop.longitude,
                      label: stop.label ?? "", address: stop.address ?? "",
                      customerName: customers.find(customer => customer.id === stop.customer_id)?.customer_name,
                    }])} fallback={routeEmbedUrl() ? (
                    <iframe
                      title={t('fsm.routes.routeMapFor').replace('{name}', route.name)}
                      src={routeEmbedUrl()}
                      loading="lazy"
                      allowFullScreen
                      referrerPolicy="no-referrer-when-downgrade"
                      style={{ width: "100%", minHeight: "320px", border: "0", borderRadius: "0.375rem" }}
                    />
                  ) : (
                    <p style={{ fontSize: "0.875rem", color: "#6b7280" }}>{t('fsm.routes.noCoordsForRoute')}</p>
                  )} />
                </div>
              )}

              {expandedRouteId === route.id && (
                <fieldset className="min-w-0 border-t border-border bg-muted p-4" disabled={loading || loadingStops || assigning || savingRouteCustomers || loadedRoute !== route.id}>
                  <div style={{ border: "1px solid #e5e7eb", background: "#fff", borderRadius: "0.375rem", padding: "0.75rem", marginBottom: "0.75rem" }}>
                    <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>{t('fsm.routes.customersOnRoute')}</div>
                    <div style={{ fontSize: "0.7rem", color: "#6b7280", marginBottom: "0.5rem" }}>{t('fsm.routes.onlyAssignedCustomers').replace('{territory}', territories.find((territory) => territory.id === route.territory_id)?.name ?? t('fsm.routes.thisTerritory'))}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.4rem", maxHeight: "220px", overflowY: "auto" }}>
                      {customers.filter((customer) => customer.is_active !== false && customer.assigned_territory_id === route.territory_id).map((customer) => (
                        <label key={customer.id} style={{ display: "flex", gap: "0.45rem", padding: "0.45rem", border: "1px solid #e5e7eb", borderRadius: "0.35rem", fontSize: "0.76rem" }}>
                          <input type="checkbox" checked={selectedRouteCustomerIds.includes(customer.id)} onChange={(event) => setSelectedRouteCustomerIds((current) => event.target.checked ? [...current, customer.id] : current.filter((id) => id !== customer.id))} />
                          <span>{customer.customer_name}{customer.shop_name ? ` · ${customer.shop_name}` : ""}</span>
                        </label>
                      ))}
                    </div>
                    <button style={{ ...smallButtonStyle, marginTop: "0.6rem" }} disabled={!directoryReady || assigning || savingRouteCustomers || loadedRoute !== route.id} onClick={() => saveRouteCustomers(route)}>{savingRouteCustomers ? t('fsm.routes.saving') : t('fsm.routes.saveRouteCustomers').replace('{count}', String(selectedRouteCustomerIds.length))}</button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem", flexWrap: "wrap" }}>
                    <label style={{ fontSize: "0.75rem", color: "#374151" }}>{t('fsm.routes.assignedEmployee')}</label>
                    <select
                      style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.75rem" }}
                      disabled={assigning || !directoryReady}
                      value={employee}
                      onChange={(e) => {
                        setExcluded(null);
                        setEmployeeDraft(e.target.value);
                      }}
                    >
                      <option value="">{t('fsm.routes.unassigned')}</option>
                      {salesmen
                        .filter((s) => ["salesman", "field_officer", "collection_officer", "delivery_rider", "supervisor"].includes(s.designation))
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name} ({s.designation.replace(/_/g, " ")})
                      </option>
                    ))}
                    </select>
                    {employee && <fieldset disabled={assignmentBlocked} className="basis-full rounded border border-border bg-card p-4 text-sm">
                      <legend>{t('fsm.routes.customerAssignment')}</legend>
                      <p>{t('fsm.routes.pinExclude')}</p>
                      {pins.map(pin => <label key={pin.id} className="flex min-h-11 items-center gap-3">
                        <input type="checkbox" checked={!omitted.includes(pin.id)} onChange={event =>
                          setExcluded(event.target.checked ? omitted.filter(id => id !== pin.id) : [...omitted, pin.id])} />
                        {pin.customer_name}
                      </label>)}
                    </fieldset>}
                    {membershipDirty && <span role="status">{t('fsm.routes.saveRouteCustomers').replace('{count}', String(selectedRouteCustomerIds.length))}</span>}
                    <button style={smallButtonStyle} disabled={assignmentBlocked} onClick={() => assignSalesman(route, employee)}>{t('fsm.routes.saveAssignment')}</button>
                  </div>

                  <h4 style={{ fontSize: "0.875rem", fontWeight: 600, margin: "0 0 0.5rem" }}>{t('fsm.routes.stops')}</h4>

                  {loadingStops ? (
                    <p style={{ fontSize: "0.875rem", color: "#6b7280" }}>{t('fsm.routes.loadingStops')}</p>
                  ) : stops.length === 0 ? (
                    <p style={{ fontSize: "0.875rem", color: "#6b7280", marginBottom: "0.75rem" }}>
                      No stops yet. Add a customer stop or a custom location with coordinates below.
                    </p>
                  ) : (
                    <div style={{ border: "1px solid #e5e7eb", borderRadius: "0.375rem", marginBottom: "0.75rem" }}>
                      {stops.map((stop, stopIndex) => {
                        const label = stop.label ?? customerLabel(stop.customer_id) ?? "Stop";
                        const hasCoords = stop.latitude != null && stop.longitude != null;
                        return (
                          <div
                            key={stop.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "0.5rem 0.75rem",
                              borderTop: stopIndex === 0 ? "none" : "1px solid #e5e7eb",
                              gap: "0.5rem",
                              flexWrap: "wrap",
                            }}
                          >
                            <div style={{ fontSize: "0.8rem" }}>
                              <span style={{ fontWeight: 600, color: "#374151" }}>
                                {stop.stop_order}. {label}
                              </span>
                              <span style={{ color: "#6b7280", marginLeft: "0.5rem" }}>
                                {hasCoords
                                  ? `${stop.latitude!.toFixed(6)}, ${stop.longitude!.toFixed(6)}`
                                  : "no coordinates"}
                                {stop.address ? ` · ${stop.address}` : ""}
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: "0.375rem", alignItems: "center" }}>
                              <button style={smallButtonStyle} onClick={() => navigateStop(stop)} disabled={!hasCoords}>
                                {t('fsm.routes.navigate')}
                              </button>
                              <button style={smallButtonStyle} onClick={() => writeStop(() => moveStop(route.id, stopIndex, -1))} disabled={stopIndex === 0}>
                                ↑
                              </button>
                              <button style={smallButtonStyle} onClick={() => writeStop(() => moveStop(route.id, stopIndex, 1))} disabled={stopIndex === stops.length - 1}>
                                ↓
                              </button>
                              <button
                                style={{ ...smallButtonStyle, background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" }}
                                onClick={() => writeStop(() => removeStop(route.id, stop.id))}
                              >
                                {t('fsm.routes.remove')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div
                    style={{
                      border: "1px dashed #d1d5db",
                      borderRadius: "0.375rem",
                      padding: "0.75rem",
                      display: "grid",
                      gap: "0.5rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                      alignItems: "end",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <label style={{ fontSize: "0.7rem", color: "#374151" }}>{t('fsm.routes.customerOptional')}</label>
                      <select
                        style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }}
                        value={draft.customerId}
                        onChange={(e) => setDraftField("customerId", e.target.value)}
                      >
                        <option value="">{t('fsm.routes.customStop')}</option>
                        {customers.filter((customer) => customer.assigned_territory_id === route.territory_id).map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.customer_name}
                            {customer.shop_name ? ` (${customer.shop_name})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <label style={{ fontSize: "0.7rem", color: "#374151" }}>{t('fsm.routes.stopLabel')}</label>
                      <input
                        style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }}
                        value={draft.label}
                        onChange={(e) => setDraftField("label", e.target.value)}
                        placeholder="e.g. Madina Traders"
                      />
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <label style={{ fontSize: "0.7rem", color: "#374151" }}>{t('fsm.routes.address')}</label>
                      <input
                        style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }}
                        value={draft.address}
                        onChange={(e) => setDraftField("address", e.target.value)}
                        placeholder={t('fsm.routes.shopAddress')}
                      />
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <label style={{ fontSize: "0.7rem", color: "#374151" }}>{t('fsm.routes.latitude')}</label>
                      <input
                        style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }}
                        value={draft.latitude}
                        onChange={(e) => setDraftField("latitude", e.target.value)}
                        placeholder="e.g. 31.5204"
                      />
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <label style={{ fontSize: "0.7rem", color: "#374151" }}>{t('fsm.routes.longitude')}</label>
                      <input
                        style={{ ...inputStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }}
                        value={draft.longitude}
                        onChange={(e) => setDraftField("longitude", e.target.value)}
                        placeholder="e.g. 74.3587"
                      />
                    </div>
                    <button style={{ ...buttonStyle, padding: "0.375rem 0.75rem", fontSize: "0.8rem" }} onClick={() => writeStop(() => addStop(route.id))}>
                      {t('fsm.routes.addStop')}
                    </button>
                  </div>
                </fieldset>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
