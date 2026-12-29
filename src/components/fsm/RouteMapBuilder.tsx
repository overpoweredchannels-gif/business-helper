"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadGoogleMaps, onGoogleMapsAuthFailure } from "@/lib/maps/client-loader";
import { acquireBrowserLocation, getBrowserLocationErrorMessage } from "@/lib/location/browser-geolocation";
import { withinTerritoryRadius } from "@/lib/sales/route-pins";
import { useRegional } from "@/components/regional/RegionalProvider";

export interface RouteMapStop {
  key: string;
  customerName?: string;
  customerId?: string | null;
  label: string;
  address: string;
  latitude: number;
  longitude: number;
}

type RouteMapBuilderProps = {
  territoryArea?: { centerLat: number; centerLng: number; radiusKm: number } | null;
  customers?: Array<{ id: string; customer_name: string; shop_name?: string | null; assigned_territory_id?: string | null; latitude?: number | null; longitude?: number | null; address?: string | null }>;
  stops: RouteMapStop[];
  onReorder?: (fromIndex: number, toIndex: number) => void;
} & ({
  readOnly: true;
  fallback: React.ReactNode;
  onJoinTerritory?: never;
  onCreateCustomer?: never;
  onAddStop?: never;
  onRemoveStop?: never;
} | {
  readOnly?: false;
  fallback?: never;
  onJoinTerritory: (customerId: string) => Promise<void>;
  onCreateCustomer: (input: { id: string; customer_name: string; latitude: number; longitude: number; address: string }) => Promise<{ id: string; customer_name: string }>;
  onAddStop: (stop: RouteMapStop) => void;
  onRemoveStop: (key: string) => void;
});

/**
 * Interactive route planner. When a territory is selected its coverage area is
 * drawn. Search or tap a shop and choose a customer to drop a
 * numbered stop; the app draws markers + a connecting polyline and previews the
 * route. Every stop carries exact lat/lng so the salesman can navigate it.
 */
export default function RouteMapBuilder({
  readOnly, fallback,
  territoryArea,
  customers = [],
  stops,
  onJoinTerritory, onCreateCustomer,
  onAddStop,
  onRemoveStop,
  onReorder,
}: RouteMapBuilderProps) {
  const { t } = useRegional();
  const googleRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<any[]>([]);
  const customerMarkersRef = useRef<any[]>([]);
  const pickedMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<any>(null);

  const dialog = useRef<HTMLDialogElement>(null);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const requestId = useRef("");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [locating, setLocating] = useState(false);
  const [pickedPlace, setPickedPlace] = useState<{
    name: string;
    address: string;
    lat: number;
    lng: number;
  } | null>(null);

  const selectMapPlace = useCallback((place: { name: string; address: string; lat: number; lng: number }, options?: { customerId?: string; allowOutsideTerritory?: boolean }) => {
    if (dialog.current?.open) return;
    if (!options?.allowOutsideTerritory && territoryArea && !withinTerritoryRadius(territoryArea, place.lat, place.lng)) {
      setSelectionError(`That pin is outside the territory (${territoryArea.radiusKm} km radius). Pick a shop inside the highlighted area.`);
      return;
    }
    requestId.current = "";
    setNewName("");
    setSelectedCustomerId(options?.customerId ?? "");
    setPickedPlace(place);
    dialog.current?.showModal();
    setSearchValue(`${place.name}${place.address && place.address !== place.name ? ` — ${place.address}` : ""}`);
    setSelectionError(null);
    if (pickedMarkerRef.current) pickedMarkerRef.current.setMap(null);
    if (googleRef.current && mapRef.current) {
      pickedMarkerRef.current = new googleRef.current.maps.Marker({
        position: { lat: place.lat, lng: place.lng },
        map: mapRef.current,
        title: place.name,
        animation: googleRef.current.maps.Animation.DROP,
      });
      mapRef.current.setCenter({ lat: place.lat, lng: place.lng });
      mapRef.current.setZoom(17);
    }
  }, [territoryArea]);

  const clearPickedPlace = () => {
    setPickedPlace(null);
    setSelectionError(null);
    if (pickedMarkerRef.current) {
      pickedMarkerRef.current.setMap(null);
      pickedMarkerRef.current = null;
    }
  };

  const redraw = useCallback(() => {
    if (!googleRef.current || !mapRef.current) return;
    const google = googleRef.current;
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    if (stops.length === 0) return;

    const bounds = new google.maps.LatLngBounds();
    const path = stops.map((stop, index) => {
      const latlng = new google.maps.LatLng(stop.latitude, stop.longitude);
      const marker = new google.maps.Marker({
        position: latlng,
        map: mapRef.current,
        label: {
          text: stop.customerName ? `${index + 1} · ${stop.customerName}` : String(index + 1),
          className: stop.customerName ? "rounded bg-primary px-2 py-1 shadow" : undefined,
          color: getComputedStyle(document.body).getPropertyValue("--color-primary-foreground").trim(),
          fontWeight: "700",
        },
        title: stop.label,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          labelOrigin: new google.maps.Point(0, stop.customerName ? -2.6 : 0),
          scale: 9,
          fillColor: "#2563eb",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });
      markersRef.current.push(marker);
      bounds.extend(latlng);
      return latlng;
    });

    if (path.length >= 2) {
      polylineRef.current = new google.maps.Polyline({
        path,
        map: mapRef.current,
        strokeColor: "#2563eb",
        strokeOpacity: 0.9,
        strokeWeight: 4,
      });
    }

    if (path.length === 1) {
      mapRef.current.setCenter(path[0]);
      mapRef.current.setZoom(17);
    } else {
      mapRef.current.fitBounds(bounds, 60);
    }
  }, [stops]);

  useEffect(() => {
    if (status === "ready") redraw();
  }, [status, redraw]);

  // Customers who already have an exact saved location appear on the map
  // automatically — tap a green pin to add that customer as the next stop
  // without searching for the shop again.
  const pinnedCustomers = customers.filter((customer) =>
    !readOnly
    && customer.latitude != null && customer.longitude != null
    && Number.isFinite(customer.latitude) && Number.isFinite(customer.longitude)
    && !stops.some((stop) => stop.customerId === customer.id)
    && (!territoryArea || withinTerritoryRadius(territoryArea, customer.latitude, customer.longitude)));
  const pinnedCustomerIds = pinnedCustomers.map((customer) => customer.id).join(",");
  useEffect(() => {
    if (status !== "ready" || !googleRef.current || !mapRef.current) return;
    const google = googleRef.current;
    customerMarkersRef.current.forEach((marker) => marker.setMap(null));
    customerMarkersRef.current = pinnedCustomers.map((customer) => {
      const marker = new google.maps.Marker({
        position: { lat: customer.latitude!, lng: customer.longitude! },
        map: mapRef.current,
        title: `${customer.customer_name}${customer.shop_name ? ` (${customer.shop_name})` : ""} — tap to add as stop`,
        label: {
          text: customer.customer_name,
          className: "rounded bg-card px-2 py-1 shadow",
          fontWeight: "600",
        },
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          labelOrigin: new google.maps.Point(0, -2.6),
          scale: 8,
          fillColor: "#16a34a",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });
      marker.addListener("click", () => {
        selectMapPlace({
          name: customer.shop_name || customer.customer_name,
          address: customer.address ?? "",
          lat: customer.latitude!,
          lng: customer.longitude!,
        }, { customerId: customer.id });
      });
      return marker;
    });
    return () => {
      customerMarkersRef.current.forEach((marker) => marker.setMap(null));
      customerMarkersRef.current = [];
    };
    // pinnedCustomers is rebuilt each render; its id list is the stable key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, pinnedCustomerIds, selectMapPlace]);

  // Start the route from where the user is standing: select the device's
  // current location on the map (allowed outside the territory — it is the
  // route's starting point, not a shop pin), then confirm it as a stop.
  const selectCurrentLocation = async () => {
    if (locating) return;
    setLocating(true);
    setSelectionError(null);
    try {
      const position = await acquireBrowserLocation();
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      let address = "";
      if (googleRef.current) {
        address = await new Promise<string>((resolve) => {
          new googleRef.current.maps.Geocoder().geocode(
            { location: { lat, lng } },
            (results: any[], geocodeStatus: string) =>
              resolve(geocodeStatus === "OK" ? results?.[0]?.formatted_address ?? "" : ""),
          );
        });
      }
      selectMapPlace(
        { name: "Current location", address, lat, lng },
        { customerId: "custom", allowOutsideTerritory: true },
      );
    } catch (error) {
      setSelectionError(getBrowserLocationErrorMessage(error));
    } finally {
      setLocating(false);
    }
  };

  const initMap = useCallback(() => {
    if (googleRef.current && mapRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const google = googleRef.current;
    const defaultCenter =
      territoryArea
        ? { lat: territoryArea.centerLat, lng: territoryArea.centerLng }
        : { lat: 31.5204, lng: 74.3587 };
    const map = new google.maps.Map(canvas, {
      zoom: 12,
      center: defaultCenter,
      mapTypeId: google.maps.MapTypeId.ROADMAP,
      streetViewControl: false,
      fullscreenControl: true,
      mapTypeControl: false,
    });
    mapRef.current = map;

    const reverseGeocode = (lat: number, lng: number) => {
      const geocoder = new google.maps.Geocoder();
      geocoder.geocode({ location: { lat, lng } }, (results: any[], geocodeStatus: string) => {
        const result = geocodeStatus === "OK" ? results?.[0] : null;
        if (!result) {
          selectMapPlace({ name: t('fsm.routes.map.mapLocation'), address: "", lat, lng });
          return;
        }
        selectMapPlace({
          name: result.formatted_address ?? t('fsm.routes.map.mapLocation'),
          address: result.formatted_address ?? "",
          lat,
          lng,
        });
      });
    };

    if (!readOnly) map.addListener("click", (event: any) => {
      if (!event.latLng) return;
      const lat = event.latLng.lat();
      const lng = event.latLng.lng();
      if (event.placeId && google.maps.places) {
        event.stop?.();
        const places = new google.maps.places.PlacesService(map);
        places.getDetails(
          { placeId: event.placeId, fields: ["name", "formatted_address", "geometry"] },
          (place: any, placeStatus: string) => {
            if (placeStatus === google.maps.places.PlacesServiceStatus.OK && place?.geometry?.location) {
              selectMapPlace({
                name: place.name ?? place.formatted_address ?? t('fsm.routes.map.mapLocation'),
                address: place.formatted_address ?? "",
                lat: place.geometry.location.lat(),
                lng: place.geometry.location.lng(),
              });
              return;
            }
            reverseGeocode(lat, lng);
          },
        );
        return;
      }
      reverseGeocode(lat, lng);
    });

    if (territoryArea) {
      const circle = new google.maps.Circle({
        map,
        center: { lat: territoryArea.centerLat, lng: territoryArea.centerLng },
        radius: territoryArea.radiusKm * 1000,
        fillColor: "#22c55e",
        fillOpacity: 0.12,
        strokeColor: "#16a34a",
        strokeWeight: 2,
        clickable: false,
      });
      map.fitBounds(circle.getBounds());
    }

    if (searchInputRef.current && google.maps.places) {
      const auto = new google.maps.places.Autocomplete(searchInputRef.current, {
        fields: ["name", "formatted_address", "geometry"],
      });
      autocompleteRef.current = auto;
      auto.addListener("place_changed", () => {
        const place = auto.getPlace();
        if (!place || !place.geometry || !place.geometry.location) return;
        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();
        selectMapPlace({
          name: place.name ?? place.formatted_address ?? t('fsm.routes.map.stopFallback'),
          address: place.formatted_address ?? "",
          lat,
          lng,
        });
      });
    }

    setStatus("ready");
  }, [readOnly, selectMapPlace, territoryArea, t]);

  useEffect(() => {
    let cancelled = false;
    const showLoadError = (error: unknown) => {
      if (cancelled) return;
      setStatus("error");
      // The loader names the real cause (missing NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
      // gm_authFailure key rejection, or a blocked script) instead of always
      // blaming a missing key.
      setLoadError(error instanceof Error ? error.message : t('fsm.routes.map.apiKeyMissing'));
    };
    const unsubscribe = onGoogleMapsAuthFailure(showLoadError);
    loadGoogleMaps()
      .then((google) => {
        if (cancelled) return;
        googleRef.current = google;
        initMap();
      })
      .catch(showLoadError);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [initMap, t]);

  const addPicked = async () => {
    if (readOnly || !pickedPlace || saving) return;
    let customer = customers.find(item => item.id === selectedCustomerId);
    if (selectedCustomerId === "new" || (customer && !customer.assigned_territory_id)) {
      setSaving(true);
      try {
        if (customer) {
          await onJoinTerritory(customer.id);
        } else {
          requestId.current ||= crypto.randomUUID();
          customer = await onCreateCustomer({
            id: requestId.current, customer_name: newName.trim(), address: pickedPlace.address,
            latitude: pickedPlace.lat, longitude: pickedPlace.lng,
          });
        }
      } catch (error) {
        setSelectionError(error instanceof Error ? error.message : "Unable to save customer.");
        return;
      } finally {
        setSaving(false);
      }
    }
    onAddStop({
      key: `${pickedPlace.lat}-${pickedPlace.lng}-${Date.now()}`,
      customerName: customer?.customer_name,
      customerId: customer?.id ?? null,
      label: customer
        ? `${customer.customer_name}${customer.shop_name ? ` (${customer.shop_name})` : ""} — ${pickedPlace.name}`
        : pickedPlace.name,
      address: pickedPlace.address,
      latitude: pickedPlace.lat,
      longitude: pickedPlace.lng,
    });
    dialog.current?.close();
    clearPickedPlace();
    setSearchValue("");
  };

  if (readOnly) return loadError ? fallback : <div ref={canvasRef} className="h-80 w-full rounded-lg" />;

  if (loadError) {
    return (
      <div role="status" className="rounded-lg border border-border bg-muted p-4 text-sm text-foreground">
        {loadError}
      </div>
    );
  }

  return (
    <div style={{ marginTop: "0.75rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.5rem", flexWrap: "wrap" }}>
        <input
          ref={searchInputRef}
          type="text"
          placeholder={t('fsm.routes.map.searchPlaceholder')}
          value={searchValue}
          onChange={(e) => {
            setSearchValue(e.target.value);
            clearPickedPlace();
          }}
          disabled={status !== "ready"}
          style={{
            flex: "1 1 240px",
            padding: "0.5rem 0.75rem",
            border: "1px solid #d1d5db",
            borderRadius: "0.375rem",
            fontSize: "0.875rem",
            background: "#fff",
            color: "#111827",
          }}
        />
        <button
          type="button"
          onClick={selectCurrentLocation}
          disabled={status !== "ready" || locating}
          className="min-h-11 rounded border border-input bg-card px-3 text-sm font-medium text-foreground disabled:opacity-50"
        >
          {locating ? "Finding your location..." : "Start from my current location"}
        </button>
      </div>
      {pinnedCustomers.length > 0 && (
        <p className="mb-2 text-xs text-body">
          {pinnedCustomers.length} customer(s) with a saved exact location are pinned in green — tap a pin to add that customer as the next stop.
        </p>
      )}
      <dialog ref={dialog} aria-label={t('fsm.routes.pinTitle')} className="m-auto w-96 max-w-[94vw] rounded-lg bg-card p-5 text-foreground shadow-lg backdrop:bg-foreground/40"
        onCancel={event => {
          if (saving) event.preventDefault();
          else { clearPickedPlace(); setSearchValue(""); }
        }}>
        {pickedPlace && <div className="space-y-4 text-sm">
          <h3 className="font-semibold">{pickedPlace.name}</h3>
          <p>{pickedPlace.lat.toFixed(6)}, {pickedPlace.lng.toFixed(6)}</p>
          <label className="block">{t('fsm.routes.pinCustomer')}
            <select className="mt-1 min-h-11 w-full rounded border border-input bg-card p-2" disabled={saving}
              value={selectedCustomerId} onChange={event => { setSelectedCustomerId(event.target.value); setSelectionError(null); }}>
              <option value="">{t('fsm.routes.pinChoose')}</option>
              <option value="new">+ {t('fsm.routes.pinQuick')}</option>
              {customers.filter(c => !stops.some(stop => stop.customerId === c.id)).map(c =>
                <option key={c.id} value={c.id}>{c.customer_name}{c.shop_name && ` · ${c.shop_name}`}{!c.assigned_territory_id && ` (${t('fsm.routes.unassigned')})`}</option>)}
              <option value="custom">{t('fsm.routes.map.customLocationOption')}</option>
            </select>
          </label>
          {selectedCustomerId === "new" && <label className="block">{t('fsm.routes.pinName')}
            <input className="my-1 min-h-11 w-full rounded border border-input p-2" maxLength={150} disabled={saving}
              value={newName} onChange={event => { setNewName(event.target.value); requestId.current = ""; }} />
            {t('fsm.routes.pinNewHint')}
          </label>}
          {customers.some(c => c.id === selectedCustomerId && !c.assigned_territory_id) &&
            <p>{t('fsm.routes.pinJoinHint')}</p>}
          <p>{t('fsm.routes.pinSaveHint')}</p>
          {selectionError && <p role="alert">{selectionError}</p>}
          <div className="flex gap-3">
            <button className="min-h-11 rounded bg-primary px-4 text-primary-foreground disabled:opacity-50"
              disabled={saving || !selectedCustomerId || (selectedCustomerId === "new" && !newName.trim())} onClick={addPicked}>
              {saving ? t('fsm.routes.saving') : selectedCustomerId === "new" ? t('fsm.routes.pinCreate') : t('fsm.routes.pinAdd')}
            </button>
            <button className="min-h-11 px-2" disabled={saving} onClick={() => { dialog.current?.close(); clearPickedPlace(); setSearchValue(""); }}>{t('common.cancel')}</button>
          </div>
        </div>}
      </dialog>

      {selectionError && !pickedPlace && <p role="alert" className="mb-2 rounded-lg bg-warning/10 p-3 text-sm text-warning-text">{selectionError}</p>}
      <div
        ref={canvasRef}
        style={{ width: "100%", height: "340px", borderRadius: "0.5rem", border: "1px solid #e5e7eb" }}
      />

      {territoryArea && (
        <p style={{ fontSize: "0.75rem", color: "#16a34a", margin: "0.5rem 0 0" }}>
          Territory area shown in green ({territoryArea.radiusKm} km radius). Add stops inside it to build the route.
        </p>
      )}

      {stops.length > 0 && (
        <div style={{ marginTop: "0.5rem", border: "1px solid #e5e7eb", borderRadius: "0.375rem", overflow: "hidden" }}>
          {stops.map((stop, index) => (
            <div
              key={stop.key}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "0.5rem 0.75rem",
                borderTop: index === 0 ? "none" : "1px solid #e5e7eb",
                gap: "0.5rem",
                flexWrap: "wrap",
                fontSize: "0.8rem",
              }}
            >
              <div>
                <span style={{ fontWeight: 600, color: "#374151" }}>
                  {index + 1}. {stop.label}
                </span>
                {stop.customerId && <span style={{ color: "#166534", marginLeft: "0.5rem" }}>{t('fsm.routes.map.customerTagged')}</span>}
                {stop.address && <span style={{ color: "#6b7280", marginLeft: "0.5rem" }}>{stop.address}</span>}
                <span style={{ color: "#9ca3af", marginLeft: "0.5rem" }}>
                  {stop.latitude.toFixed(6)}, {stop.longitude.toFixed(6)}
                </span>
              </div>
              <div style={{ display: "flex", gap: "0.25rem" }}>
                {onReorder && (
                  <>
                    <button
                      disabled={index === 0}
                      onClick={() => onReorder(index, index - 1)}
                      style={{ fontSize: "0.75rem", cursor: index === 0 ? "not-allowed" : "pointer" }}
                    >
                      ↑
                    </button>
                    <button
                      disabled={index === stops.length - 1}
                      onClick={() => onReorder(index, index + 1)}
                      style={{ fontSize: "0.75rem", cursor: index === stops.length - 1 ? "not-allowed" : "pointer" }}
                    >
                      ↓
                    </button>
                  </>
                )}
                <button
                  onClick={() => onRemoveStop(stop.key)}
                  style={{
                    fontSize: "0.75rem",
                    cursor: "pointer",
                    background: "#fee2e2",
                    color: "#991b1b",
                    border: "1px solid #fecaca",
                    borderRadius: "0.25rem",
                  }}
                >
                  {t('sell.remove')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
