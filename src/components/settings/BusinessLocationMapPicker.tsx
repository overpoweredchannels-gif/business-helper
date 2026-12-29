"use client";
import { useEffect, useRef, useState } from "react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { loadGoogleMaps, onGoogleMapsAuthFailure } from "@/lib/maps/client-loader";

export interface BusinessLocationSelection { address: string; city: string; latitude: number; longitude: number; mapsUrl: string; }
interface Props { latitude: string; longitude: string; disabled?: boolean; onSelect: (s: BusinessLocationSelection) => void; }

export default function BusinessLocationMapPicker({ latitude, longitude, disabled, onSelect }: Props) {
  const { t } = useRegional();
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const googleRef = useRef<any>(null);
  const placesRef = useRef<any>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
  const [status, setStatus] = useState<"loading"|"ready"|"error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<any[]>([]);

  const emit = (lat: number, lng: number, address = "", city = "", placeId = "") => {
    onSelectRef.current({ address, city, latitude: lat, longitude: lng,
      mapsUrl: placeId ? `https://www.google.com/maps/place/?q=place_id:${placeId}` : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` });
  };

  useEffect(() => {
    let cancelled = false;
    const showLoadError = (error: unknown) => {
      if (cancelled) return;
      setLoadError(error instanceof Error ? error.message : null);
      setStatus("error");
    };
    const unsubscribe = onGoogleMapsAuthFailure(showLoadError);
    (async () => {
      let google;
      try {
        google = await loadGoogleMaps();
      } catch (error) {
        showLoadError(error);
        return;
      }
      if (cancelled) return;
      if (!google || !mapDivRef.current) { setStatus("error"); return; }
      googleRef.current = google;
      const lat = parseFloat(latitude), lng = parseFloat(longitude);
      const center = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : { lat: 31.5204, lng: 74.3587 };
      const map = new google.maps.Map(mapDivRef.current, { center, zoom: Number.isFinite(lat) ? 16 : 11, mapTypeControl: false, streetViewControl: false });
      mapRef.current = map;
      const marker = new google.maps.Marker({ map, position: center, draggable: !disabled });
      markerRef.current = marker;
      marker.addListener("dragend", () => { const p = marker.getPosition(); if (p) emit(p.lat(), p.lng()); });
      map.addListener("click", (e: any) => { if (disabled || !e.latLng) return; marker.setPosition(e.latLng); emit(e.latLng.lat(), e.latLng.lng()); });
      if (google.maps.places?.AutocompleteService) placesRef.current = new google.maps.places.AutocompleteService();
      setStatus("ready");
    })();
    return () => { cancelled = true; unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!query.trim() || !placesRef.current) { setSuggestions([]); return; }
    const id = setTimeout(() => {
      placesRef.current.getPlacePredictions({ input: query }, (preds: any[], st: string) => {
        setSuggestions(st === "OK" && preds ? preds.slice(0, 6) : []);
      });
    }, 250);
    return () => clearTimeout(id);
  }, [query]);

  const choose = (pred: any) => {
    const google = googleRef.current; if (!google) return;
    const svc = new google.maps.places.PlacesService(mapRef.current);
    svc.getDetails({ placeId: pred.place_id, fields: ["name","formatted_address","geometry","address_components","place_id"] }, (place: any, st: string) => {
      if (st !== "OK" || !place?.geometry?.location) return;
      const loc = place.geometry.location;
      mapRef.current?.setCenter(loc); mapRef.current?.setZoom(17);
      markerRef.current?.setPosition(loc);
      const cityComp = (place.address_components || []).find((c: any) => c.types?.includes("locality") || c.types?.includes("administrative_area_level_2"));
      setQuery(place.name || pred.description || "");
      setSuggestions([]);
      emit(loc.lat(), loc.lng(), place.formatted_address || pred.description || "", cityComp?.long_name || "", place.place_id || pred.place_id);
    });
  };

  if (status === "error") return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{t('settings.mapsUnavailable')}</p>
      {loadError && <p role="status" className="text-xs text-muted-foreground">{loadError}</p>}
    </div>
  );
  return (
    <div className="space-y-2">
      <label className="flex min-w-0 flex-col gap-2 text-sm">
        <span className="font-medium text-foreground">{t('settings.searchBusinessLocation')}</span>
        <input type="text" value={query} disabled={disabled} placeholder={t('settings.searchBusinessLocationHint')}
          onChange={(e) => setQuery(e.target.value)} autoComplete="off"
          className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
      </label>
      {suggestions.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-border bg-card shadow-workspace-card">
          {suggestions.map((s) => (
            <li key={s.place_id}>
              <button type="button" disabled={disabled} onClick={() => choose(s)}
                className="min-h-11 w-full px-3 py-2 text-left text-sm text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {s.description}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div ref={mapDivRef} className="h-64 w-full overflow-hidden rounded-lg border border-border" aria-label={t('settings.searchBusinessLocation')} />
      <p className="text-xs text-muted-foreground">{t('settings.mapsSearchHint')}</p>
    </div>
  );
}
