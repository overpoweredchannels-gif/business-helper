'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRegional } from '@/components/regional/RegionalProvider';
import { SaveFeedbackToast, type SaveFeedback } from './SaveFeedbackToast';
import { CREATABLE_PAYMENT_ACCOUNT_TYPES, type PaymentAccountType } from '@/features/business-settings/payment-accounts';
import { buildPaymentCardText, buildPaymentCardShareLink, preTickedAccountIds, type PaymentCardAccount } from '@/features/business-settings/payment-card';
import { currencies } from '@/lib/regional/settings';

/** Slice 06A — Payment Accounts management (owner). Compact list + add/edit
 * form. Balances shown are OPENING balances only (R04) — never current;
 * live per-account in/out arrives with posting (06B+) and reporting (07A).
 * Cash is built in and not addable here (R05). Archive, never delete (R08). */

interface Account {
  id: string; accountType: PaymentAccountType; displayName: string;
  accountTitle: string | null; providerName: string | null;
  accountNumber: string | null; iban: string | null; walletNumber: string | null;
  currency: string; openingBalance: number | string; openingBalanceAsOf: string;
  isEnabled: boolean; archivedAt: string | null; includeInPaymentMessages?: boolean; updatedAt: string;
}
type Props = { request: (url: string, init?: RequestInit) => Promise<Response>; canEdit: boolean; booksCurrency: string };

const control = 'min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
const label = 'mb-1 block text-sm font-semibold text-foreground';
const today = () => new Date().toISOString().slice(0, 10);

export function PaymentAccountsPanel({ request, canEdit, booksCurrency }: Props) {
  const { t } = useRegional();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<SaveFeedback | null>(null);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [cardSelected, setCardSelected] = useState<string[] | null>(null);
  const [ledger, setLedger] = useState<Record<string, { currency: string; totalIn: number; totalOut: number; balance: number }>>({});
  const blank = { accountType: 'bank' as PaymentAccountType, displayName: '', accountTitle: '', providerName: '', accountNumber: '', iban: '', walletNumber: '', currency: booksCurrency, openingBalance: '', openingBalanceAsOf: today(), isEnabled: true };
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    try {
      const res = await request('/api/identity/organization/payment-accounts');
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.setupNeeded) { setSetupNeeded(true); setAccounts([]); return; }
      if (!res.ok) throw new Error(data.error || 'load');
      setAccounts(data.accounts ?? []); setError(null);
      try {
        const lr = await request('/api/identity/organization/payment-accounts/ledger');
        const ld = await lr.json().catch(() => ({}));
        if (lr.ok && Array.isArray(ld.accounts)) {
          const map: typeof ledger = {};
          for (const row of ld.accounts) map[row.accountId ?? 'cash'] = row;
          setLedger(map);
        }
      } catch { /* opening balances still shown */ }
    } catch { setError(t('settings.paLoadError')); }
  }, [request, t]);
  useEffect(() => { void load(); }, [load]);

  const openNew = () => { setForm({ ...blank, currency: booksCurrency, openingBalanceAsOf: today() }); setEditing('new'); };
  const openEdit = (a: Account) => {
    setForm({
      accountType: a.accountType, displayName: a.displayName,
      accountTitle: a.accountTitle ?? '', providerName: a.providerName ?? '',
      accountNumber: a.accountNumber ?? '', iban: a.iban ?? '', walletNumber: a.walletNumber ?? '',
      currency: a.currency, openingBalance: String(a.openingBalance ?? 0),
      openingBalanceAsOf: a.openingBalanceAsOf ?? today(), isEnabled: a.isEnabled,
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
    return true;
  };
  const save = async () => {
    if (busy || !canEdit || editing === null) return;
    setBusy(true); setError(null);
    try {
      const ok = editing === 'new'
        ? await send({ ...form }, 'POST')
        : await send({ id: editing.id, expectedUpdatedAt: editing.updatedAt, ...form }, 'PATCH');
      if (!ok) return;
      setEditing(null); setToast({ id: Date.now(), kind: 'success', message: t('settings.paSaved') });
      await load();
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
      setToast({ id: Date.now(), kind: 'success', message: t('settings.paSaved') });
      await load();
    } catch (e) { setError(e instanceof Error && e.message !== 'save' ? e.message : t('settings.paSaveError')); }
    finally { setBusy(false); }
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

  return (
    <div className="min-w-0 space-y-4">
      <SaveFeedbackToast feedback={toast} onDismiss={() => setToast(null)} />
      <p className="text-sm text-muted-foreground">{t('settings.paIntro')}</p>
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive-bg px-4 py-3 text-sm font-medium text-destructive">{error}</p>}
      {accounts === null && <p role="status" className="text-sm text-muted-foreground">{t('settings.loading')}</p>}
      {accounts !== null && (
        <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-workspace-card">
          <li className="flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-foreground">{t('settings.paType.cash')}</span>
              <span className="mt-0.5 block truncate text-sm text-muted-foreground">{t('settings.paCashBuiltIn')}</span>
            </span>
            {ledger.cash && (
              <span className="shrink-0 text-end">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('settings.paBalance')}</span>
                <span className="block text-sm font-semibold tabular-nums text-foreground">{ledger.cash.currency} {ledger.cash.balance.toLocaleString()}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">{t('settings.paMoneyIn')} {ledger.cash.totalIn.toLocaleString()} · {t('settings.paMoneyOut')} {ledger.cash.totalOut.toLocaleString()}</span>
              </span>
            )}
          </li>
          {accounts.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-foreground">{a.displayName}
                  {a.archivedAt
                    ? <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{t('settings.paArchived')}</span>
                    : !a.isEnabled && <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{t('settings.paDisabled')}</span>}
                </span>
                <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                  {[typeLabel(a.accountType), a.providerName, a.walletNumber || a.iban || a.accountNumber, a.currency].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{ledger[a.id] ? t('settings.paBalance') : t('settings.paOpening')}</span>
                <span className="block text-sm font-semibold tabular-nums text-foreground">{a.currency} {(ledger[a.id]?.balance ?? Number(a.openingBalance ?? 0)).toLocaleString()}</span>
                {ledger[a.id] && <span className="block text-xs tabular-nums text-muted-foreground">{t('settings.paMoneyIn')} {ledger[a.id].totalIn.toLocaleString()} · {t('settings.paMoneyOut')} {ledger[a.id].totalOut.toLocaleString()}</span>}
              </span>
              {canEdit && (
                <span className="flex shrink-0">
                  <button type="button" onClick={() => openEdit(a)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-primary transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paEdit')}</button>
                  <button type="button" disabled={busy} onClick={() => void archiveToggle(a)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {a.archivedAt ? t('settings.paRestore') : t('settings.paArchive')}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {accounts !== null && accounts.length > 0 && editing === null && (() => {
        const cardAccounts = accounts as unknown as PaymentCardAccount[];
        const selected = cardSelected ?? preTickedAccountIds(cardAccounts);
        const text = buildPaymentCardText('', cardAccounts, selected);
        return (
          <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5">
            <h4 className="text-base font-bold text-foreground">{t('settings.paCardTitle')}</h4>
            <p className="text-sm text-muted-foreground">{t('settings.paCardHint')}</p>
            <div className="space-y-1">
              {cardAccounts.filter((a) => !a.archivedAt).map((a) => (
                <label key={a.id} className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground">
                  <input type="checkbox" className="size-5 accent-primary" checked={selected.includes(a.id)}
                    onChange={(e) => setCardSelected(e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id))} />
                  {a.displayName} · {a.currency}
                </label>
              ))}
            </div>
            <pre className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-sm text-foreground">{text}</pre>
            <div className="flex flex-wrap gap-3">
              <a href={buildPaymentCardShareLink(text)} target="_blank" rel="noreferrer"
                className="flex min-h-11 items-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paCardShare')}</a>
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(text); setToast({ id: Date.now(), kind: 'success', message: t('settings.paCardCopied') }); }}
                className="min-h-11 rounded-xl border border-input px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paCardCopy')}</button>
            </div>
          </section>
        );
      })()}
      {canEdit && editing === null && (
        <button type="button" onClick={openNew} className="min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('settings.paAdd')}</button>
      )}
      {canEdit && editing !== null && (
        <form className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-workspace-card sm:p-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h4 className="text-base font-bold text-foreground">{editing === 'new' ? t('settings.paAdd') : t('settings.paEdit')}</h4>
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <div><label className={label} htmlFor="pa-type">{t('settings.paType')}</label>
              <select id="pa-type" className={control} value={form.accountType} disabled={editing !== 'new'} onChange={(e) => setType(e.target.value as PaymentAccountType)}>
                {CREATABLE_PAYMENT_ACCOUNT_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
              </select></div>
            <div><label className={label} htmlFor="pa-name">{t('settings.paDisplayName')}</label>
              <input id="pa-name" className={control} value={form.displayName} maxLength={80} required placeholder={t('settings.paTitleHint')} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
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
              <input id="pa-opening-asof" type="date" className={control} dir="ltr" max={today()} value={form.openingBalanceAsOf} onChange={(e) => setForm({ ...form, openingBalanceAsOf: e.target.value })} /></div>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground">
            <input type="checkbox" className="size-5 accent-primary" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
            {t('settings.paEnabled')}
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
