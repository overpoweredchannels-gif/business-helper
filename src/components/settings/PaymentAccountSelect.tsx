'use client';
import { useEffect, useRef, useState } from 'react';
import { useRegional } from '@/components/regional/RegionalProvider';
import { parsePostingSelection, type PostingSelection } from '@/features/business-settings/payment-posting';

/** Slice 06C/06D — account picker for payment forms. Cash is the built-in
 * default (null). Owner sees full names; employee gets the masked
 * pick-list from the API (R03) — no balances, no full identifiers.
 * All postings use the workspace amount and a unit rate. */

interface Selectable {
  id: string; accountType: string; displayName: string; currency: string;
  maskedIdentifier?: string | null; isEnabled?: boolean; archivedAt?: string | null;
}
type Props = {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  booksCurrency: string;
  /** Books-currency amount being recorded (string from the form). */
  booksAmount: string;
  onChange: (selection: PostingSelection | null, error: string | null, account?: Selectable) => void;
  /** Override for money-out forms ("Paid from account"); default is the
   * money-in label. Native label keeps its {currency} placeholder. */
  label?: string;
  nativeLabel?: string;
  /** Controlled selection ('' = Cash) so the parent can keep the
   * payment type and the account in agreement. */
  selectedId?: string;
  onUserSelect?: (id: string) => void;
  /** Optional combined tender/account selector for collection forms. */
  paymentMethod?: string;
  onMethodChange?: (method: string) => void;
  /** The parent keys an edit picker by the saved payment ID. */
  saved?: { id: string; currency: string; nativeAmount: string; rate: string };
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PaymentAccountSelect({ request, booksCurrency, booksAmount, onChange, label, selectedId: controlledId, onUserSelect, saved, paymentMethod, onMethodChange }: Props) {
  const { t } = useRegional();
  const [accounts, setAccounts] = useState<Selectable[]>([]);
  const [lookupPending, setLookupPending] = useState(true);
  const [ownSelectedId, setOwnSelectedId] = useState(saved?.id ?? '');
  const selectedId = controlledId ?? ownSelectedId;
  // Last emitted (selection, error): the parse effect re-runs whenever
  // the accounts list identity changes (each mounted picker fetches its
  // own copy), and re-emitting an identical selection made parents
  // rewrite row state from stale snapshots — reverting a just-picked
  // account to Cash. Emit only on a real change.
  const lastEmitted = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    request('/api/identity/organization/payment-accounts')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live || !res.ok) return;
        const rows = (data.accounts ?? []) as Selectable[];
        setAccounts(rows.filter((a) => a.isEnabled !== false && !a.archivedAt));
      })
      .catch(() => { /* Cash remains available for an explicit new choice. */ })
      .finally(() => { if (live) setLookupPending(false); });
    return () => { live = false; };
  }, [request]);

  const selected = accounts.find((a) => a.id === selectedId) ?? null;

  useEffect(() => {
    const emit = (selection: PostingSelection | null, error: string | null) => {
      const key = JSON.stringify([selectedId, selection, error, selected?.accountType, selected?.displayName]);
      if (lastEmitted.current === key) return;
      lastEmitted.current = key;
      onChange(selection, error, selected ?? undefined);
    };
    if (!selected) {
      emit(null, selectedId && selectedId !== 'unselected' ? t(lookupPending ? 'settings.paAccountChecking' : 'settings.paSavedAccountUnavailable') : null);
      return;
    }
    const parsed = parsePostingSelection(
      {
        paymentAccountId: selected.id,
        accountCurrency: selected.currency,
        accountAmount: booksAmount,
        exchangeRate: '1',
      },
      selected.currency,
      booksCurrency,
    );
    if ('error' in parsed) emit(null, parsed.error);
    else emit(parsed.value, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selected?.id, selected?.currency, selected?.accountType, selected?.displayName, lookupPending, booksAmount, booksCurrency, t]);

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-foreground/80">
        <span>{label ?? t('settings.paSelectAccount')}</span>
        <select
          data-entry-no-advance
          value={onMethodChange ? (selectedId || paymentMethod || 'cash') : selectedId}
          onChange={(e) => {
            const value = e.target.value;
            if (onMethodChange) {
              if (!['cash','card','other'].includes(value)) { onMethodChange('bank'); const id = value; setOwnSelectedId(id); onUserSelect?.(id); }
              else { onMethodChange(value); setOwnSelectedId(''); onUserSelect?.(''); }
            } else { setOwnSelectedId(value); onUserSelect?.(value); }
          }}
          className={control}
        >
          {selectedId === 'unselected' && <option disabled value="unselected">{t('settings.paSplitChooseAccount')}</option>}
          <option value={onMethodChange ? "cash" : ""}>{t('money.cash')}</option>
          {onMethodChange && <><option value="card">{t('money.card')}</option><option value="other">{t('money.cheque')}</option></>}
          {selectedId && selectedId !== 'unselected' && !selected && (
            <option disabled value={selectedId}>{t(lookupPending ? 'settings.paAccountChecking' : 'settings.paSavedAccountUnavailable')}</option>
          )}
          {accounts.filter(a => a.currency === booksCurrency).map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}{a.maskedIdentifier ? ` ${a.maskedIdentifier}` : ''} · {a.currency}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
