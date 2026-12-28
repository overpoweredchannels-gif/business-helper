'use client';
import { useEffect, useRef, useState } from 'react';
import { useRegional } from '@/components/regional/RegionalProvider';
import { parsePostingSelection, type PostingSelection } from '@/features/business-settings/payment-posting';

/** Slice 06C/06D — account picker for payment forms. Cash is the built-in
 * default (null). Owner sees full names; employee gets the masked
 * pick-list from the API (R03) — no balances, no full identifiers.
 * Foreign-currency account: native amount + that day's rate are required,
 * never silently converted (default #6). Same currency: native = books. */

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
  /** The parent keys an edit picker by the saved payment ID. */
  saved?: { id: string; currency: string; nativeAmount: string; rate: string };
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PaymentAccountSelect({ request, booksCurrency, booksAmount, onChange, label, nativeLabel, selectedId: controlledId, onUserSelect, saved }: Props) {
  const { t } = useRegional();
  const [accounts, setAccounts] = useState<Selectable[]>([]);
  const [lookupPending, setLookupPending] = useState(true);
  const [ownSelectedId, setOwnSelectedId] = useState(saved?.id ?? '');
  const selectedId = controlledId ?? ownSelectedId;
  const [nativeAmount, setNativeAmount] = useState(saved?.nativeAmount ?? '');
  const [rate, setRate] = useState(saved?.rate ?? '');
  const [originalBooksAmount] = useState(booksAmount);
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
  const foreign = !!selected && selected.currency.toUpperCase() !== booksCurrency.toUpperCase();

  useEffect(() => {
    const emit = (selection: PostingSelection | null, error: string | null) => {
      const key = JSON.stringify([selectedId, selection, error, selected?.accountType, selected?.displayName]);
      if (lastEmitted.current === key) return;
      lastEmitted.current = key;
      onChange(selection, error, selected ?? undefined);
    };
    if (!selected) {
      emit(null, selectedId ? t(lookupPending ? 'settings.paAccountChecking' : 'settings.paSavedAccountUnavailable') : null);
      return;
    }
    const preservingSaved = saved?.id === selected.id && saved.currency !== "" &&
      originalBooksAmount === booksAmount && saved.nativeAmount === nativeAmount && saved.rate === rate;
    if (preservingSaved && saved.currency !== selected.currency) {
      emit(null, t('settings.paSavedAccountUnavailable'));
      return;
    }
    if (preservingSaved) {
      // The recorded rate may predate a change to the organization's books
      // currency. Validate the native fields without assigning a new rate.
      const historical = parsePostingSelection({
        paymentAccountId: selected.id, accountCurrency: selected.currency,
        accountAmount: nativeAmount, exchangeRate: rate,
      }, selected.currency, rate === '1' ? selected.currency : '');
      if ('error' in historical) emit(null, historical.error);
      else emit(historical.value, null);
      return;
    }
    const parsed = parsePostingSelection(
      {
        paymentAccountId: selected.id,
        accountCurrency: selected.currency,
        accountAmount: foreign ? nativeAmount : booksAmount,
        exchangeRate: foreign ? rate : '1',
      },
      selected.currency,
      booksCurrency,
    );
    if ('error' in parsed) emit(null, parsed.error);
    else emit(parsed.value, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selected?.id, selected?.currency, selected?.accountType, selected?.displayName, lookupPending, nativeAmount, rate, booksAmount, booksCurrency, t]);

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-foreground/80">
        <span>{label ?? t('settings.paSelectAccount')}</span>
        <select
          data-entry-no-advance
          value={selectedId}
          onChange={(e) => { setOwnSelectedId(e.target.value); onUserSelect?.(e.target.value); setNativeAmount(''); setRate(''); }}
          className={control}
        >
          <option value="">{t('money.cash')}</option>
          {selectedId && !selected && (
            <option disabled value={selectedId}>{t(lookupPending ? 'settings.paAccountChecking' : 'settings.paSavedAccountUnavailable')}</option>
          )}
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}{a.maskedIdentifier ? ` ${a.maskedIdentifier}` : ''} · {a.currency}
            </option>
          ))}
        </select>
      </label>
      {foreign && selected && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{(nativeLabel ?? t('settings.paNativeAmount')).replace('{currency}', selected.currency)}</span>
            <input type="number" inputMode="decimal" value={nativeAmount}
              onChange={(e) => setNativeAmount(e.target.value)} className={control} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{t('settings.paExchangeRate')}</span>
            <input type="number" inputMode="decimal" value={rate}
              onChange={(e) => setRate(e.target.value)} className={control} />
          </label>
        </div>
      )}
    </div>
  );
}
