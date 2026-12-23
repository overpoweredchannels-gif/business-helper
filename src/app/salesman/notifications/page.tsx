"use client";

import { useCallback, useEffect, useState } from "react";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { Bell, Loader2, CheckCheck, Trash2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { MessageKey } from "@/lib/regional/messages";

const CATEGORY_COLORS: Record<string, string> = {
  draft_sale: "bg-warning/10 text-warning-text",
  approval: "bg-primary/10 text-primary",
  target: "bg-secondary text-primary",
  route: "bg-success/10 text-success",
  duty: "bg-muted text-muted-foreground",
  off_route: "bg-destructive/10 text-destructive",
  missed_customer: "bg-destructive/10 text-destructive",
  inventory: "bg-warning/10 text-warning-text",
  attendance: "bg-primary/10 text-primary",
  leave: "bg-destructive/10 text-destructive",
  collection: "bg-success/10 text-success",
  general: "bg-muted text-muted-foreground",
};

interface Notif {
  id: string;
  category: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export default function NotificationsPage() {
  const { t } = useRegional();
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const CATEGORY_LABELS: Record<string, MessageKey> = {
    draft_sale: 'salesman.notif.cat.draft_sale', approval: 'salesman.notif.cat.approval', target: 'salesman.notif.cat.target', route: 'salesman.notif.cat.route', duty: 'salesman.notif.cat.duty',
    off_route: 'salesman.notif.cat.off_route', missed_customer: 'salesman.notif.cat.missed_customer', inventory: 'salesman.notif.cat.inventory',
    attendance: 'salesman.notif.cat.attendance', leave: 'salesman.notif.cat.leave', collection: 'salesman.notif.cat.collection', general: 'salesman.notif.cat.general',
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authorizedFetch("/api/notifications?limit=100");
      const data = await readApiResponse(res, t('salesman.notif.loadFailed'));
      setNotifs(data.notifications ?? []);
    } catch {
      setError(t('salesman.notif.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const updateInbox = async (method: "PATCH" | "DELETE", id?: string) => {
    setSaving(true);
    setMessage(null);
    const failure = t('salesman.notif.updateFailed');
    try {
      await readApiResponse(await authorizedFetch("/api/notifications", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { action: "mark_all_read" }),
      }), failure);
      setNotifs(previous => method === "DELETE" ? previous.filter(item => item.id !== id)
        : previous.map(item => !id || item.id === id ? { ...item, is_read: true } : item));
      if (!id) setMessage({ type: "ok", text: t('salesman.notif.markedAllRead') });
    } catch {
      setMessage({ type: "error", text: failure });
    } finally {
      setSaving(false);
    }
  };

  const unread = notifs.filter((n) => !n.is_read).length;

  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.notif.title')}</h1>
          <p className="text-sm text-body mt-1">{unread > 0 ? t('salesman.notif.unread').replace('{count}', String(unread)) : t('salesman.notif.allCaughtUp')}</p>
        </div>
        <button
          onClick={() => void updateInbox("PATCH")}
          disabled={saving || unread === 0}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <CheckCheck className="size-4" /> {t('salesman.notif.markAllRead')}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}<button type="button" onClick={load} className="min-h-11 px-2 underline focus-visible:ring-2 focus-visible:ring-ring">{t('dashboard.retry')}</button>
        </div>
      )}
      {message && (
        <div role={message.type === "error" ? "alert" : "status"} className={cn(
          "rounded-2xl border p-4 text-sm",
          message.type === "ok" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive-bg text-destructive",
        )}>
          {message.text}
        </div>
      )}

      {loading ? (
        <div role="status" className="grid gap-2">
          <p className="flex items-center gap-2 text-sm text-body"><Loader2 className="size-4 text-primary motion-safe:animate-spin" />{t('salesman.notif.loading')}</p>
          {[1, 2, 3].map(item => <div key={item} aria-hidden="true" className="h-16 rounded-xl bg-muted motion-safe:animate-pulse" />)}
        </div>
      ) : notifs.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <Bell className="size-8 text-light-text mx-auto mb-3" />
          <p className="text-sm text-body">{t('salesman.notif.noNotif')}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {notifs.map((n) => (
            <div
              key={n.id}
              className={cn("flex items-start gap-3 px-5 py-4", !n.is_read && "bg-primary-light/50")}
            >
              <div className={cn("mt-0.5 px-2 py-1 rounded-full text-[11px] font-medium shrink-0", CATEGORY_COLORS[n.category] ?? "bg-muted text-muted-foreground")}>
                {CATEGORY_LABELS[n.category] ? t(CATEGORY_LABELS[n.category]) : n.category}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <div className={cn("text-sm font-medium text-foreground", !n.is_read && "font-semibold")}>{n.title}</div>
                  {!n.is_read && <span className="size-2 rounded-full bg-primary shrink-0" />}
                </div>
                <p className="text-sm text-body mt-0.5">{n.body}</p>
                <div className="text-[11px] text-light-text mt-1">{new Date(n.created_at).toLocaleString()}</div>
              </div>
              <div className="flex flex-col gap-2 shrink-0">
                {!n.is_read && (
                  <button disabled={saving} onClick={() => void updateInbox("PATCH", n.id)} className="min-h-11 px-2 text-xs text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t('salesman.notif.markRead')}</button>
                )}
                <button disabled={saving} onClick={() => void updateInbox("DELETE", n.id)} className="flex min-h-11 items-center gap-1 px-2 text-xs text-destructive hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  <Trash2 className="size-3" /> {t('salesman.notif.remove')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
