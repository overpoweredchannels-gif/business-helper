"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { Route as RouteIcon, Loader2, MapPin, ChevronRight, AlertCircle } from "lucide-react";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { useRegional } from "@/components/regional/RegionalProvider";

interface RouteItem {
  id: string;
  name: string;
  description?: string | null;
  assigned_salesman_id?: string | null;
  route_frequency?: string;
  is_active?: boolean;
}

export default function MyRoutesPage() {
  const { t } = useRegional();
  const [territory, setTerritory] = useState<string | null>(null);
  const [routeTerritory, setRouteTerritory] = useState<string | null>(null);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const routesRes = await cloudFetch("/api/routes?scope=mine");
      const routesData = await readApiResponse(routesRes, t('salesman.routes.loadFailed'));
      if (Array.isArray(routesData.routes)) {
        setRoutes(routesData.routes);
        setTerritory(routesData.territory?.name ?? null);
        setRouteTerritory(routesData.routeTerritory?.name ?? null);
      } else {
        setError(t('salesman.routes.loadFailed'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('tracking.networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const freqLabels: Record<string, string> = { daily: t('fsm.routes.freqDaily'), weekly: t('fsm.routes.freqWeekly'), monthly: t('fsm.routes.freqMonthly'), none: t('common.none') };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="size-8 text-primary animate-spin" />
        <p className="text-sm text-body">{t('salesman.routes.loading')}</p>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.routes.title')}</h1>
        <p className="text-sm text-body mt-1">{t('salesman.routes.subtitle')}</p>
        {!error && <p className="mt-2 text-sm text-foreground">Assigned territory · <bdi>{territory ?? t('salesman.dash.noTerritory')}</bdi></p>}
        {!error && routeTerritory && routeTerritory !== territory && <p className="text-sm text-body">Route territory · <bdi>{routeTerritory}</bdi></p>}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {!error && routes.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <RouteIcon className="size-8 text-light-text mx-auto mb-3" />
          <p className="text-sm text-body">{t('salesman.routes.noRoutes')}</p>
          <p className="text-xs text-light-text mt-1">{t('salesman.routes.noRoutesHint')}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {routes.map((r) => (
            <Link key={r.id} href={`/salesman/routes/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-muted/40 transition-colors">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-primary-light flex items-center justify-center">
                  <RouteIcon className="size-5 text-primary" />
                </div>
                <div>
                  <div className="font-medium text-foreground">{r.name}</div>
                  <div className="text-xs text-body">{r.description || t('salesman.routes.routeFallback').replace('{frequency}', freqLabels[r.route_frequency ?? "daily"] ?? r.route_frequency ?? "daily")}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {r.is_active === false && <span className="text-xs text-light-text">{t('salesman.routes.inactive')}</span>}
                <MapPin className="size-4 text-light-text" />
                <ChevronRight className="size-4 text-light-text" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
