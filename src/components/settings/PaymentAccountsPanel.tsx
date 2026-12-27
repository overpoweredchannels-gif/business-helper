'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRegional } from '@/components/regional/RegionalProvider';
import { SaveFeedbackToast, type SaveFeedback } from './SaveFeedbackToast';
import { CREATABLE_PAYMENT_ACCOUNT_TYPES, type PaymentAccountType } from '@/features/business-settings/payment-accounts';
import { buildPaymentCardText, buildPaymentCardShareLink, preTickedAccountIds, type PaymentCardAccount } from '@/features/business-settings/payment-card';
import { currencies } from '@/lib/regional/settings';
import { Banknote, Landmark, Smartphone, Plus, ArrowLeftRight, SquarePen, History, WalletCards } from 'lucide-react';

/** Slice 06A — Payment Accounts management (owner). Compact list + add/edit
 * form. Cash is built in and not addable here (R05). Archive, never delete
 * (R08). Balances are owner-only (default #5): an employee (canEdit false)
 * sees the masked pick-list only — no balance, no WhatsApp card, no
 * transfers, no history. Audit fixes 25 Dec: transfer form wired to
 * /payment-transfers, per-account ledger history, WhatsApp card carries
 * the business name and hides disabled accounts, and the
 * include-in-payment-messages choice is editable in the account form. */

interface Account {
  id: string; accountType: PaymentAccountType; displayName: string;
  accountTitle: string | null; providerName: string | null;
  accountNumber: string | null; iban: string | null; walletNumber: string | null;
  maskedIdentifier?: string | null;
  currency: string; openingBalance: number | string; openingBalanceAsOf: string;
  isEnabled: boolean; archivedAt: string | null; includeInPaymentMessages?: boolean; updatedAt: string;
}
interface LedgerEntry { date: string; kind: string; amount: number; direction: 'in' | 'out' }
interface LedgerRow { currency: string; totalIn: number; totalOut: number; balance: number; entries?: LedgerEntry[] }
type Props = {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  canEdit: boolean; booksCurrency: string; businessName?: string;
};

const control = 'min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
const label = 'mb-1 block text-sm font-semibold text-foreground';
let cachedPanel: { accounts: Account[]; ledger: Record<string, LedgerRow> } | null = null;
// Cold reload: seed from sessionStorage (display fields + balances only,
// never account numbers/IBAN/wallet) so balances show instantly instead
// of a Loading screen; the live load then reconciles.
const PANEL_CACHE_KEY = 'aankh:payment-accounts-panel:v1';
function readPanelCache(): typeof cachedPanel {
  if (cachedPanel) return cachedPanel;
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(PANEL_CACHE_KEY) : null;
    if (raw) { const parsed = JSON.parse(raw); if (Array.isArray(parsed?.accounts)) cachedPanel = parsed; }
  } catch { /* ignore */ }
  return cachedPanel;
}
function writePanelCache() {
  try {
    if (!cachedPanel || typeof sessionStorage === 'undefined') return;
    const accounts = cachedPanel.accounts.map((a) => ({ ...a, accountNumber: null, iban: null, walletNumber: null }));
    sessionStorage.setItem(PANEL_CACHE_KEY, JSON.stringify({ accounts, ledger: cachedPanel.ledger }));
  } catch { /* ignore */ }
}
const today = () => new Date().toISOString().slice(0, 10);
const fmtMoney = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function PaymentAccountsPanel({ request, canEdit, booksCurrency, businessName = '' }: Props) {
  const { t } = useRegional();
  const [accounts, setAccounts] = useState<Account[] | null>(() => readPanelCache()?.accounts ?? null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<SaveFeedback | null>(null);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [cardSelected, setCardSelected] = useState<string[] | null>(null);
  const [ledger, setLedger] = useState<Record<string, LedgerRow>>(() => readPanelCache()?.ledger ?? {});
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [transfer, setTransfer] = useState({ from: '', to: '', amount: '', date: today(), notes: '' });
  const transferKeyRef = useRef<string | null>(null);
  const blank = { accountType: 'bank' as PaymentAccountType, displayName: '', accountTitle: '', providerName: '', accountNumber: '', iban: '', walletNumber: '', currency: booksCurrency, openingBalance: '', openingBalanceAsOf: today(), isEnabled: true, includeInPaymentMessages: true };
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    // Accounts render as soon as they arrive; the ledger (full-history
    // aggregation) fills balances in behind them. Awaiting both together
    // left the page on "Loading" every visit and the cache was only
    // populated after the slow ledger finished, so leaving early meant
    // the next visit started from Loading again.
    const ledgerPromise = canEdit
      ? request('/api/identity/organization/payment-accounts/ledger').catch(() => null)
      : Promise.resolve(null);
    try {
      const res = await request('/api/identity/organization/payment-accounts');
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.setupNeeded) { setSetupNeeded(true); setAccounts([]); return; }
      if (!res.ok) throw new Error(data.error || 'load');
      setAccounts(data.accounts ?? []); cachedPanel = { accounts: data.accounts ?? [], ledger: cachedPanel?.ledger ?? {} }; writePanelCache(); setError(null);
    } catch { setError(t('settings.paLoadError')); }
    // Balances/history are owner-only; employees never call the ledger.
    if (!canEdit) { setLedger({}); return; }
    const lr = await ledgerPromise;
    if (lr) {
      const ld = await lr.json().catch(() => ({}));
      if (lr.ok && Array.isArray(ld.accounts)) {
        const map: Record<string, LedgerRow> = {};
        for (const row of ld.accounts) map[row.accountId ?? 'cash'] = row;
        setLedger(map); if (cachedPanel) { cachedPanel.ledger = map; writePanelCache(); }
      }
    }
  }, [request, t, canEdit]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (editing !== null) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [editing]);

  const openNew = () => { setForm({ ...blank, currency: booksCurrency, openingBalanceAsOf: today() }); setEditing('new'); };
  const openEdit = (a: Account) => {
    setForm({
      accountType: a.accountType, displayName: a.displayName,
      accountTitle: a.accountTitle ?? '', providerName: a.providerName ?? '',
      accountNumber: a.accountNumber ?? '', iban: a.iban ?? '', walletNumber: a.walletNumber ?? '',
      currency: a.currency, openingBalance: String(a.openingBalance ?? 0),
      openingBalanceAsOf: a.openingBalanceAsOf ?? today(), isEnabled: a.isEnabled,
      includeInPaymentMessages: a.includeInPaymentMessages !== false,
    });
    setEditing(a);
  };
  const send = async (body: Record<string, unknown>, method: 'POST' | 'PATCH') => {
    const res = await request('/api/identity/organization/payment-accounts', {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data.setupNeeded) { setSetupNeeded(true); return false; }
    if (!res.ok) throw new Error(data.error || 'save');
    return (data.account ?? true) as Account | true;
  };
  // Apply the server-returned account immediately so the list, archive
  // state and opening balance are current without waiting for a reload.
  const upsert = (result: Account | true) => {
    if (result === true) return;
    setAccounts((prev) => {
      const rows = prev ?? [];
      const next = rows.some((a) => a.id === result.id)
        ? rows.map((a) => (a.id === result.id ? result : a))
        : [...rows, result];
      cachedPanel = { accounts: next, ledger: cachedPanel?.ledger ?? {} }; writePanelCache();
      return next;
    });
  };
  const save = async () => {
    if (busy || !canEdit || editing === null) return;
    setBusy(true); setError(null);
    try {
      const ok = editing === 'new'
        ? await send({ ...form }, 'POST')
        : await send({ id: editing.id, expectedUpdatedAt: editing.updatedAt, ...form }, 'PATCH');
      if (!ok) return;
      upsert(ok);
      setEditing(null); setToast({ id: Date.now(), kind: 'success', message: t('settings.paSaved') });
      setBusy(false);
      void load();
    } catch (e) { setError(e instanceof Error && e.message !== 'save' ? e.message : t('settings.paSaveError')); }
    finally { setBusy(false); }
  };
  const archiveToggle = async (a: Account) => {
    if (busy || !canEdit) return;
    setBusy(true); setError(null);
    try {
      const ok = await send(
        { id: a.id, expectedUpdatedAt: a.updatedAt, action: a.archivedAt ? 'restore' : 'archive' },
        'PATCH',
      );
      if (!ok) return;
      upsert(ok);
      setToast({ id: Date.now(), kind: 'success', message: t('settings.paSaved') });
      setBusy(false);
      void load();
    } catch (e) { setError(e instanceof Error && e.message !== 'save' ? e.message : t('settings.paSaveError')); }
    finally { setBusy(false); }
  };

  const sideCurrency = (side: string) =>
    side === '' ? booksCurrency : accounts?.find((a) => a.id === side)?.currency ?? booksCurrency;
  const saveTransfer = async () => {
    if (busy || !canEdit) return;
    setError(null);
    if (transfer.from === transfer.to) { setError(t('settings.paTransferDifferent')); return; }
    const fromCurrency = sideCurrency(transfer.from);
    const toCurrency = sideCurrency(transfer.to);
    if (fromCurrency !== toCurrency) {
      setError(t('settings.paTransferSameCurrency').replaceAll('{currency}', booksCurrency));
      return;
    }
    setBusy(true);
    try {
      if (!transferKeyRef.current) {
        transferKeyRef.current = typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID() : `transfer-${Date.now()}-${Math.random()}`;
      }
      const res = await request('/api/identity/organization/payment-transfers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromAccountId: transfer.from || null,
          toAccountId: transfer.to || null,
          amount: transfer.amount, currency: fromCurrency,
          transferDate: transfer.date, notes: transfer.notes || null,
          requestKey: transferKeyRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.setupNeeded) { setSetupNeeded(true); return; }
      if (!res.ok) throw new Error(data.error || 'transfer');
      transferKeyRef.current = null;
      setTransferOpen(false);
      setTransfer({ from: '', to: '', amount: '', date: today(), notes: '' });
      // Optimistic balance move so both sides update instantly; the
      // background load then reconciles with the server ledger.
      const amount = Number(transfer.amount) || 0;
      setLedger((prev) => {
        const next = { ...prev };
        const fromKey = transfer.from || 'cash';
        const toKey = transfer.to || 'cash';
        if (next[fromKey]) next[fromKey] = { ...next[fromKey], balance: next[fromKey].balance - amount, totalOut: next[fromKey].totalOut + amount };
        if (next[toKey]) next[toKey] = { ...next[toKey], balance: next[toKey].balance + amount, totalIn: next[toKey].totalIn + amount };
        if (cachedPanel) { cachedPanel.ledger = next; writePanelCache(); }
        return next;
      });
      setToast({ id: Date.now(), kind: 'success', message: t('settings.paTransferSaved') });
      setBusy(false);
      void load();
    } catch (e) {
      setError(e instanceof Error && e.message !== 'transfer' ? e.message : t('settings.paTransferError'));
    } finally { setBusy(false); }
  };

  if (setupNeeded) return <p role="note" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t('settings.paSetupNeeded')}</p>;
  const typeLabel = (type: PaymentAccountType) => type === 'easypaisa' ? 'Easypaisa' : type === 'jazzcash' ? 'JazzCash' : t(`settings.paType.${type}` as never);
  const isWallet = form.accountType === 'easypaisa' || form.accountType === 'jazzcash';
  const setType = (accountType: PaymentAccountType) =>
    setForm({
      ...form, accountType,
      currency: accountType === 'easypaisa' || accountType === 'jazzcash' ? 'PKR' : form.currency,
      ...(accountType === 'easypaisa' || accountType === 'jazzcash'
        ? { accountNumber: '', iban: '' }
        : { walletNumber: '' }),
    });
  const kindLabel = (kind: string) => ({
    customer_payment: t('settings.paLedgerCustomerPayment'),
    supplier_payment: t('settings.paLedgerSupplierPayment'),
    expense: t('settings.paLedgerExpense'),
    purchase: t('settings.paLedgerPurchase'),
    transfer_in: t('settings.paLedgerTransferIn'),
    transfer_out: t('settings.paLedgerTransferOut'),
  } as Record<string, string>)[kind] ?? kind;
  const renderHistory = (key: string) => {
    if (!canEdit || historyOpen !== key) return null;
    const entries = ledger[key]?.entries ?? [];
    return (
      <div className="w-full border-t border-border pt-3">
        {entries.length === 0
          ? <p className="text-sm text-muted-foreground">{t('settings.paHistoryEmpty')}</p>
          : (
            <ul className="space-y-1">
              {entries.map((entry, index) => (
                <li key={`${entry.date}-${entry.kind}-${index}`} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 text-foreground">{kindLabel(entry.kind)}
                    <span className="ms-2 text-muted-foreground">{entry.date?.slice(0, 10)}</span>
                  </span>
                  <span className={`shrink-0 font-semibold tabular-nums ${entry.direction === 'in' ? 'text-success' : 'text-destructive'}`}>
                    {entry.direction === 'in' ? '+' : '−'} {ledger[key]?.currency} {fmtMoney(entry.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
      </div>
    );
  };
  const historyButton = (key: string) => canEdit && ledger[key] ? (
    <button type="button" aria-expanded={historyOpen === key}
      onClick={() => setHistoryOpen(historyOpen === key ? null : key)}
      className="bs-inline-action min-h-11 rounded-lg px-3 text-sm font-semibold text-primary transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <History aria-hidden="true" className="size-4"/> {t('settings.paHistory')}
    </button>
  ) : null;
  const transferSides = (accounts ?? []).filter((a) => a.isEnabled && !a.archivedAt);

  return (
    <div className="bs-payment-panel min-w-0 space-y-4">
      <SaveFeedbackToast feedback={toast} onDismiss={() => setToast(null)} />
      <p className="text-sm text-muted-foreground">{t('settings.paIntro')}</p>
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive-bg px-4 py-3 text-sm font-medium text-destructive">{error}</p>}
      {canEdit && accounts !== null && editing === null && !transferOpen && (
        <div className="bs-payment-actions flex flex-wrap gap-3">
          <button type="button" onClick={openNew} className="min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus aria-hidden="true" className="size-4"/> {t('settings.paAdd')}</button>
          <button type="button" onClick={() => { setError(null); setTransferOpen(true); }} className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeftRight aria-hidden="true" className="size-4"/> {t('settings.paTransfer')}</button>
        </div>
      )}
      {accounts === null && (
        <ul aria-busy="true" aria-label={t('settings.loading')} className="overflow-hidden rounded-2xl border border-border bg-card shadow-workspace-card">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
              <span className="min-w-0 flex-1 space-y-2"><span className="block h-4 w-32 animate-pulse rounded bg-muted" /><span className="block h-3 w-48 max-w-full animate-pulse rounded bg-muted" /></span>
              <span className="block h-4 w-20 shrink-0 animate-pulse rounded bg-muted" />
            </li>
          ))}
        </ul>
      )}
      {accounts !== null && (
        <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-workspace-card">
          <li className="bs-payment-row flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5">
            <span className="bs-symbol"><Banknote aria-hidden="true"/></span>
            <span className="bs-payment-identity min-w-0 flex-1">
              <span className="block break-words text-[15px] font-semibold text-foreground">{t('settings.paType.cash')}</span>
              <span className="mt-0.5 block break-words text-sm text-muted-foreground">{t('settings.paCashBuiltIn')}</span>
            </span>
            {canEdit && !ledger.cash && accounts !== null && (<span className="shrink-0 text-end text-sm text-muted-foreground" aria-label={t('settings.loading')}>…</span>)}
            {canEdit && ledger.cash && (
              <span className="bs-payment-balance shrink-0 text-end">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('settings.paBalance')}</span>
                <span className={`block text-sm font-semibold tabular-nums ${ledger.cash.balance < 0 ? 'text-destructive' : 'text-foreground'}`}>{ledger.cash.currency} {fmtMoney(ledger.cash.balance)}{ledger.cash.balance < 0 ? ' ⚠' : ''}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">{t('settings.paMoneyIn')} {fmtMoney(ledger.cash.totalIn)} · {t('settings.paMoneyOut')} {fmtMoney(ledger.cash.totalOut)}</span>
              </span>
            )}
            {historyButton('cash')}
            {renderHistory('cash')}
          </li>
          {accounts.map((a) => (
            <li key={a.id} className="bs-payment-row flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
              <span className="bs-symbol">{a.accountType === 'easypaisa' || a.accountType === 'jazzcash' ? <Smartphone aria-hidden="true"/> : a.accountType === 'bank' ? <Landmark aria-hidden="true"/> : <WalletCards aria-hidden="true"/>}</span>
              <span className="bs-payment-identity min-w-0 flex-1">
                <span className="block break-words text-[15px] font-semibold text-foreground">{a.displayName}
                  {canEdit && (a.archivedAt
                    ? <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{t('settings.paArchived')}</span>
                    : !a.isEnabled && <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{t('settings.paDisabled')}</span>)}
                </span>
                <span className="mt-0.5 block break-words text-sm text-muted-foreground">
                  {canEdit
                    ? [typeLabel(a.accountType), a.providerName, a.walletNumber || a.iban || a.accountNumber, a.currency].filter(Boolean).join(' · ')
                    : [typeLabel(a.accountType), a.maskedIdentifier, a.currency].filter(Boolean).join(' · ')}
                </span>
              </span>
              {canEdit && (
                <span className="bs-payment-balance shrink-0 text-end">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{ledger[a.id] ? t('settings.paBalance') : t('settings.paOpening')}</span>
                  <span className={`block text-sm font-semibold tabular-nums ${(ledger[a.id]?.balance ?? Number(a.openingBalance ?? 0)) < 0 ? 'text-destructive' : 'text-foreground'}`}>{a.currency} {fmtMoney(ledger[a.id]?.balance ?? Number(a.openingBalance ?? 0))}{(ledger[a.id]?.balance ?? Number(a.openingBalance ?? 0)) < 0 ? ' ⚠' : ''}</span>
                  {ledger[a.id] && <span className="block text-xs tabular-nums text-muted-foreground">{t('settings.paMoneyIn')} {fmtMoney(ledger[a.id].totalIn)} · {t('settings.paMoneyOut')} {fmtMoney(ledger[a.id].totalOut)}</span>}
                </span>
              )}
              {historyButton(a.id)}
              {canEdit && (
                <span className="bs-payment-row-actions flex shrink-0 flex-wrap">
                  <button type="button" onClick={() => openEdit(a)} className="bs-inline-action min-h-11 rounded-lg px-3 text-sm font-semibold text-primary transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><SquarePen aria-hidden="true" className="size-4"/> {t('settings.paEdit')}</button>
                  {archiveConfirmId === a.id && !a.archivedAt ? (<>
                    <button type="button" disabled={busy} onClick={() => { setArchiveConfirmId(null); void archiveToggle(a); }} className="min-h-11 rounded-lg bg-destructive px-3 text-sm font-bold text-destructive-foreground transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paArchive')}?</button>
                    <button type="button" disabled={busy} onClick={() => setArchiveConfirmId(null)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.discard')}</button>
                  </>) : (
                  <button type="button" disabled={busy} onClick={() => { if (!a.archivedAt) { setArchiveConfirmId(a.id); return; } void archiveToggle(a); }} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {a.archivedAt ? t('settings.paRestore') : t('settings.paArchive')}
                  </button>)}
                </span>
              )}
              {renderHistory(a.id)}
            </li>
          ))}
        </ul>
      )}
      {canEdit && transferOpen && editing === null && (
        <form className="bs-section-card space-y-4 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5" onSubmit={(e) => { e.preventDefault(); void saveTransfer(); }}>
          <h4 className="text-base font-bold text-foreground">{t('settings.paTransfer')}</h4>
          <p className="text-sm text-muted-foreground">{t('settings.paTransferHint')}</p>{transfer.from === transfer.to && <p role="alert" className="text-sm font-medium text-destructive">{t('settings.paTransferDifferent')}</p>}
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <div><label className={label} htmlFor="pa-transfer-from">{t('settings.paTransferFrom')}</label>
              <select id="pa-transfer-from" className={control} value={transfer.from} onChange={(e) => setTransfer({ ...transfer, from: e.target.value })}>
                <option value="" disabled={transfer.to === ''}>{t('settings.paType.cash')} · {booksCurrency}</option>
                {transferSides.map((a) => <option key={a.id} value={a.id} disabled={transfer.to === a.id}>{a.displayName} · {a.currency}</option>)}
              </select></div>
            <div><label className={label} htmlFor="pa-transfer-to">{t('settings.paTransferTo')}</label>
              <select id="pa-transfer-to" className={control} value={transfer.to} onChange={(e) => setTransfer({ ...transfer, to: e.target.value })}>
                <option value="" disabled={transfer.from === ''}>{t('settings.paType.cash')} · {booksCurrency}</option>
                {transferSides.map((a) => <option key={a.id} value={a.id} disabled={transfer.from === a.id}>{a.displayName} · {a.currency}</option>)}
              </select></div>
            <div><label className={label} htmlFor="pa-transfer-amount">{t('settings.paTransferAmount')} ({sideCurrency(transfer.from)})</label>
              <input id="pa-transfer-amount" className={control} dir="ltr" inputMode="decimal" required value={transfer.amount} placeholder="0" onChange={(e) => setTransfer({ ...transfer, amount: e.target.value })} /></div>
            <div><label className={label} htmlFor="pa-transfer-date">{t('settings.paTransferDate')}</label>
              <input id="pa-transfer-date" type="date" className={control} dir="ltr" required max={today()} value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })} /></div>
            <div className="sm:col-span-2"><label className={label} htmlFor="pa-transfer-notes">{t('settings.paTransferNotes')}</label>
              <input id="pa-transfer-notes" className={control} value={transfer.notes} maxLength={500} onChange={(e) => setTransfer({ ...transfer, notes: e.target.value })} /></div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy || transfer.from === transfer.to || !(Number(transfer.amount) > 0)} className="min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paTransferSave')}</button>
            <button type="button" onClick={() => setTransferOpen(false)} className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.discard')}</button>
          </div>
        </form>
      )}
      {canEdit && accounts !== null && accounts.length > 0 && editing === null && (() => {
        const cardAccounts = accounts as unknown as PaymentCardAccount[];
        const selectable = cardAccounts.filter((a) => a.isEnabled && !a.archivedAt);
        const selected = (cardSelected ?? preTickedAccountIds(cardAccounts))
          .filter((id) => selectable.some((a) => a.id === id));
        const text = buildPaymentCardText(businessName, cardAccounts, selected);
        return (
          <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
            <h4 className="text-base font-bold text-foreground">{t('settings.paCardTitle')}</h4>
            <p className="text-sm text-muted-foreground">{t('settings.paCardHint')}</p>
            <div className="space-y-1">
              {selectable.map((a) => (
                <label key={a.id} className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground">
                  <input type="checkbox" className="size-5 accent-primary" checked={selected.includes(a.id)}
                    onChange={(e) => setCardSelected(e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id))} />
                  {a.displayName} · {a.currency}
                </label>
              ))}
            </div>
            {selected.length === 0
              ? <p role="note" className="text-sm font-medium text-muted-foreground">{t('settings.paCardNone')}</p>
              : <pre className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-sm text-foreground">{text}</pre>}
            <div className="flex flex-wrap gap-3">
              <a href={selected.length ? buildPaymentCardShareLink(text) : undefined} target="_blank" rel="noreferrer" aria-disabled={selected.length === 0}
                className={`flex min-h-11 items-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected.length === 0 ? 'pointer-events-none opacity-50' : ''}`}>{t('settings.paCardShare')}</a>
              <button type="button" disabled={selected.length === 0} onClick={() => { void navigator.clipboard?.writeText(text); setToast({ id: Date.now(), kind: 'success', message: t('settings.paCardCopied') }); }}
                className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paCardCopy')}</button>
            </div>
          </section>
        );
      })()}
      {canEdit && editing !== null && (
        <form ref={formRef} className="bs-section-card space-y-4 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h4 className="text-base font-bold text-foreground">{editing === 'new' ? t('settings.paAdd') : t('settings.paEdit')}</h4>
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <div><label className={label} htmlFor="pa-type">{t('settings.paType')}</label>
              <select id="pa-type" className={control} value={form.accountType} disabled={editing !== 'new'} onChange={(e) => setType(e.target.value as PaymentAccountType)}>
                {CREATABLE_PAYMENT_ACCOUNT_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
              </select></div>
            <div><label className={label} htmlFor="pa-name">{t('settings.paDisplayName')}</label>
              <input id="pa-name" autoFocus className={control} value={form.displayName} maxLength={80} required placeholder={t('settings.paTitleHint')} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
            <div><label className={label} htmlFor="pa-provider">{t('settings.paProvider')}</label>
              <input id="pa-provider" className={control} value={form.providerName} maxLength={80} onChange={(e) => setForm({ ...form, providerName: e.target.value })} /></div>
            <div><label className={label} htmlFor="pa-title">{t('settings.paTitle')}</label>
              <input id="pa-title" className={control} value={form.accountTitle} maxLength={120} onChange={(e) => setForm({ ...form, accountTitle: e.target.value })} /></div>
            {isWallet ? (
              <div><label className={label} htmlFor="pa-wallet">{t('settings.paWalletNumber')}</label>
                <input id="pa-wallet" className={control} dir="ltr" inputMode="tel" required value={form.walletNumber} maxLength={24} onChange={(e) => setForm({ ...form, walletNumber: e.target.value })} /></div>
            ) : (
              <>
                <div><label className={label} htmlFor="pa-number">{t('settings.paAccountNumber')}</label>
                  <input id="pa-number" className={control} dir="ltr" value={form.accountNumber} maxLength={40} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} /></div>
                <div><label className={label} htmlFor="pa-iban">IBAN</label>
                  <input id="pa-iban" className={control} dir="ltr" value={form.iban} maxLength={40} onChange={(e) => setForm({ ...form, iban: e.target.value })} /></div>
              </>
            )}
            <div><label className={label} htmlFor="pa-currency">{t('settings.paCurrency')}</label>
              <select id="pa-currency" className={control} dir="ltr" value={form.currency} disabled={editing !== 'new'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {Object.keys(currencies).map((code) => <option key={code} value={code}>{code}</option>)}
              </select></div>
            <div><label className={label} htmlFor="pa-opening">{t('settings.paOpening')}</label>
              <input id="pa-opening" className={control} dir="ltr" inputMode="decimal" value={form.openingBalance} placeholder="0" onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></div>
            <div><label className={label} htmlFor="pa-opening-asof">{t('settings.paOpeningAsOf')}</label>
              <input id="pa-opening-asof" type="date" className={control} dir="ltr" max={today()} value={form.openingBalanceAsOf} onChange={(e) => setForm({ ...form, openingBalanceAsOf: e.target.value })} />
              <p className="mt-1 text-xs text-muted-foreground">{t('settings.paOpeningAsOfHint')}{editing !== 'new' ? ' ⚠' : ''}</p></div>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground">
            <input type="checkbox" className="size-5 accent-primary" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
            {t('settings.paEnabled')}
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground">
            <input type="checkbox" className="size-5 accent-primary" checked={form.includeInPaymentMessages} onChange={(e) => setForm({ ...form, includeInPaymentMessages: e.target.checked })} />
            {t('settings.paIncludeInMessages')}
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.saveChanges')}</button>
            <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.discard')}</button>
          </div>
        </form>
      )}
    </div>
  );
}
