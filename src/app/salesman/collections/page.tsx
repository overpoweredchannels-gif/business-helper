"use client";

import { useCallback, useEffect, useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { formatBooksMoney } from "@/lib/tradeos/formatters";
import {
  Banknote, Loader2, ChevronDown, AlertCircle, CheckCircle2, Plus, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useRegional } from "@/components/regional/RegionalProvider";
import type { MessageKey } from "@/lib/regional/messages";
import { useEmployeeBooksCurrency } from "@/components/salesman/EmployeeBooksCurrency";
import { PaymentAccountSelect } from "@/components/settings/PaymentAccountSelect";
import type { PostingSelection } from "@/features/business-settings/payment-posting";

interface Collection {
  id: string;
  amount: number;
  method: string;
  status: string;
  created_at: string;
  reference_number?: string | null;
  customers?: { customer_name?: string; shop_name?: string };
}
interface Customer {
  id: string;
  customer_name: string;
  shop_name?: string;
}

export default function CollectionsPage() {
  const { t } = useRegional();
  const currency = useEmployeeBooksCurrency();
  const fmt = (amount: number) => formatBooksMoney(amount || 0, currency);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [canCreate, setCanCreate] = useState(false);
  const [canView, setCanView] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const [showNew, setShowNew] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "cheque" | "bank_transfer">("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  // Slice 06E: account received into (null = Cash; employee masked list).
  const [account, setAccount] = useState<PostingSelection | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const options = await readApiResponse(await cloudFetch("/api/collections?view=options"), t('salesman.collections.selectCustomerError'));
      setCanCreate(options.canCreate === true);
      setCanView(options.canView === true);
      setCustomers(options.customers ?? []);
      if (options.canView) {
        const data = await readApiResponse(await cloudFetch("/api/collections"), t('salesman.collections.loading'));
        setCollections(data.collections ?? []);
      } else setCollections([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('tracking.networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submit = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const amt = Number(amount);
      if (!customerId) throw new Error(t('salesman.collections.selectCustomerError'));
      if (!amt || amt <= 0) throw new Error(t('salesman.collections.validAmount'));
      if (accountError) throw new Error(accountError);
      const payload: any = { customerId, amount: amt, method };
      if (referenceNumber.trim()) payload.referenceNumber = referenceNumber.trim();
      if (notes.trim()) payload.notes = notes.trim();
      if (account?.paymentAccountId) {
        payload.paymentAccountId = account.paymentAccountId;
        payload.accountCurrency = account.accountCurrency;
        payload.accountAmount = account.accountAmount;
        payload.exchangeRate = account.exchangeRate;
      }
      const res = await cloudFetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readApiResponse(res, t('salesman.collections.recordFailed'));
      if (!data.ok) throw new Error(data.error || t('salesman.collections.recordFailed'));
      setMessage({ type: "ok", text: (data.collection?.status === "approved" ? "Collection recorded and approved." : t('salesman.collections.recorded')) + (data.accountWarning ? " " + t('settings.paAttachWarning') : "") });
      setCustomerId(""); setAmount(""); setReferenceNumber(""); setNotes("");
      setShowNew(false);
      await loadData();
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : t('salesman.collections.recordFailed') });
    } finally {
      setSaving(false);
    }
  };

  const pendingTotal = collections.filter((c) => c.status === "pending").reduce((s, c) => s + Number(c.amount), 0);
  const approvedTotal = collections.filter((c) => c.status === "approved").reduce((s, c) => s + Number(c.amount), 0);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading font-bold text-2xl text-foreground">{t('salesman.collections.title')}</h1>
          <p className="text-sm text-body mt-1">{t('salesman.collections.subtitle')}</p>
        </div>
        {canCreate && <button
          onClick={() => setShowNew(!showNew)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {showNew ? <X className="size-4" /> : <Banknote className="size-4" />}
          {showNew ? t('common.close') : t('salesman.collections.recordCollection')}
        </button>}
      </div>

      {canView && <div className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="text-xs font-medium text-light-text uppercase tracking-wide mb-1">{t('salesman.collections.pendingApproval')}</div>
          <div className="font-heading font-bold text-2xl text-warning-text">{fmt(pendingTotal)}</div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="text-xs font-medium text-light-text uppercase tracking-wide mb-1">{t('salesman.collections.approvedTotal')}</div>
          <div className="font-heading font-bold text-2xl text-success">{fmt(approvedTotal)}</div>
        </div>
      </div>}

      {message && (
        <div className={cn(
          "flex items-start gap-2 rounded-2xl border p-4 text-sm",
          message.type === "ok" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive-bg text-destructive",
        )}>
          {message.type === "ok" ? <CheckCircle2 className="size-4 mt-0.5 shrink-0" /> : <AlertCircle className="size-4 mt-0.5 shrink-0" />}
          {message.text}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive-bg p-4 text-sm text-destructive">
          <AlertCircle className="size-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {showNew && canCreate && (
        <div className="rounded-2xl border border-border bg-card p-6 grid gap-5">
          <h2 className="font-semibold text-foreground">{t('salesman.collections.recordTitle')}</h2>

          <div>
            <label className="text-sm font-medium text-foreground">{t('salesman.collections.customer')}</label>
            <div className="relative mt-1.5">
              <ChevronDown className="absolute right-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full h-11 rounded-lg border border-input bg-card px-3.5 pr-10 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring appearance-none"
              >
                <option value="">{t('salesman.collections.selectCustomer')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.shop_name || c.customer_name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-foreground">{t('salesman.collections.amount')}</label>
              <input
                type="number"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full mt-1.5 h-11 rounded-lg border border-input bg-card px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">{t('salesman.collections.method')}</label>
              <div className="mt-1.5">
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as any)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring appearance-none"
                >
                  <option value="cash">{t('salesman.collections.method.cash')}</option>
                  <option value="cheque">{t('salesman.collections.method.cheque')}</option>
                  <option value="bank_transfer">{t('salesman.collections.method.bank_transfer')}</option>
                </select>
              </div>
            </div>
          </div>

          {method !== "cash" && (
            <div>
              <label className="text-sm font-medium text-foreground">
                {method === "cheque" ? t('salesman.collections.chequeNumber') : t('salesman.collections.transferReference')}
              </label>
              <input
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder={method === "cheque" ? "e.g. CHQ-00123" : "e.g. IBTRX-8842"}
                className="w-full mt-1.5 h-11 rounded-lg border border-input bg-card px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          )}

          <PaymentAccountSelect request={cloudFetch} booksCurrency={currency} booksAmount={amount}
            onChange={(sel, err) => { setAccount(sel); setAccountError(err); }} />

          <div>
            <label className="text-sm font-medium text-foreground">{t('salesman.collections.notes')}</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('salesman.collections.anyNotes')}
              className="w-full mt-1.5 h-11 rounded-lg border border-input bg-card px-3.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <button
            onClick={submit}
            disabled={saving}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-primary-foreground font-medium disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Banknote className="size-4" />}
            {saving ? t('salesman.collections.recording') : t('salesman.collections.recordCollection')}
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('salesman.collections.loading')}</p>
        </div>
      ) : !canView ? (
        <p className="text-sm text-body">{canCreate ? "You have recording access. Collection history requires viewing access." : "Collection access has not been granted."}</p>
      ) : collections.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <Banknote className="size-8 text-light-text mx-auto mb-3" />
          <p className="text-sm text-body">{t('salesman.collections.noCollections')}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {collections.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <div className="font-medium text-foreground">{c.customers?.shop_name || c.customers?.customer_name}</div>
                <div className="text-xs text-body capitalize">{c.method.replace("_", " ")}{c.reference_number ? ` · ${c.reference_number}` : ""}</div>
                <div className="text-xs text-light-text mt-0.5">{new Date(c.created_at).toLocaleDateString()}</div>
              </div>
              <div className="flex items-center gap-3">
                <CollectionStatus status={c.status} />
                <span className="font-semibold text-foreground">{fmt(c.amount)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CollectionStatus({ status }: { status: string }) {
  const { t } = useRegional();
  const styles: Record<string, string> = {
    pending: "bg-warning/10 text-warning-text",
    approved: "bg-success/10 text-success",
    rejected: "bg-destructive/10 text-destructive",
  };
  const labels: Record<string, string> = { pending: t('salesman.collections.status.pending'), approved: t('salesman.collections.status.approved'), rejected: t('salesman.collections.status.rejected') };
  return (
    <span className={cn("px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap", styles[status] ?? "bg-muted text-muted-foreground")}>
      {labels[status] ?? status}
    </span>
  );
}
