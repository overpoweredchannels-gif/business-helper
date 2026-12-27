'use client';
import { useRegional } from '@/components/regional/RegionalProvider';
import { validateSplitLines, type PostingSelection } from '@/features/business-settings/payment-posting';
import { invoicePaymentPart } from '@/lib/payments/invoice-payment-parts';
import type { Currency } from '@/lib/regional/settings';
import type { MiniTab } from '@/lib/sales/mini-tabs';
import { PaymentAccountSelect } from './PaymentAccountSelect';

/** Slice 06E — split tender rows for customer/supplier payments
 * (approved default #1: split payments allowed). Each row is one
 * payment: an amount plus the account it moved through (Cash default,
 * employee masked pick-list, foreign native + rate — all inherited from
 * PaymentAccountSelect). The parent validates the exact sum against the
 * payment total and posts every row in one transaction. */

export interface SplitRow {
  id: string;
  amount: string;
  /** Chosen account id ('' = Cash), kept apart from `selection`: the
   * parsed selection is null while the amount is empty/invalid or a
   * foreign native amount/rate is still blank, and deriving the picker
   * value from it snapped the picker back to Cash. */
  accountId?: string;
  method?: string;
  label?: string;
  selection: PostingSelection | null;
  error: string | null;
  initialSelection?: PostingSelection | null;
}

export function splitAccountId(row: Pick<SplitRow, 'accountId' | 'selection'>) {
  return row.accountId ?? row.selection?.paymentAccountId ?? '';
}

type StoredRow = NonNullable<MiniTab['splitRows']>[number];

export function storeSplitRow(row: SplitRow): StoredRow {
  const accountId = splitAccountId(row);
  const selection = row.selection ?? (accountId === row.initialSelection?.paymentAccountId ? row.initialSelection : null);
  return { id: row.id, amount: row.amount, accountId, selection };
}

export function restoreSplitRow(row: StoredRow): SplitRow {
  const accountId = splitAccountId(row);
  const selection = accountId === row.selection?.paymentAccountId ? row.selection : null;
  return { id: row.id, amount: row.amount, accountId, selection, initialSelection: selection, error: null };
}

export function saleSplitParts(rows: SplitRow[], total: string, currency: Currency) {
  const check = validateSplitLines(total, rows.map(row => ({ booksAmount: row.amount })), currency);
  const error = rows.find(row => row.error)?.error
    ?? (rows.length < 2 || rows.length > 50 ? 'Enter between two and fifty payment lines.' : null)
    ?? (rows.some(row => !/^\d{1,12}(\.\d{1,2})?$/.test(row.amount)) ? 'Enter exact positive payment amounts.' : null)
    ?? ('error' in check ? check.error : null)
    ?? (rows.some(row => splitAccountId(row) !== (row.selection?.paymentAccountId ?? '')
      || (splitAccountId(row) && (!row.method || !row.label))) ? 'Check the selected payment accounts.' : null);
  const parts = error ? [] : rows.map(row => row.selection?.paymentAccountId
    ? invoicePaymentPart(row.amount, row.selection, row.method!, row.label!)
    : invoicePaymentPart(row.amount, null, 'cash', 'Cash'));
  return { parts, error };
}

export function newSplitRow(amount = '', selection: PostingSelection | null = null): SplitRow {
  return { id: crypto.randomUUID(), amount, selection, error: null, accountId: selection?.paymentAccountId ?? '', initialSelection: selection };
}

type Props = {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  booksCurrency: string;
  rows: SplitRow[];
  /** Functional update, never a value snapshot: each row's picker
   * emits its parsed selection from an effect, and a value built from
   * the rows prop captured at that render overwrites a choice the user
   * just made in another row (the picker visibly reverted to Cash).
   * Updaters compose against the latest state instead. */
  onChange: (update: (rows: SplitRow[]) => SplitRow[]) => void;
  /** Money-out forms pass the "Paid from account" label. */
  accountLabel?: string;
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const button = 'min-h-11 rounded border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Patch one row against the CURRENT rows (see Props.onChange). */
export function patchSplitRow(rows: SplitRow[], id: string, patch: Partial<SplitRow>): SplitRow[] {
  return rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
}

export function SplitPaymentRows({ request, booksCurrency, rows, onChange, accountLabel }: Props) {
  const { t } = useRegional();
  const update = (id: string, patch: Partial<SplitRow>) =>
    onChange((current) => patchSplitRow(current, id, patch));

  return (
    <div className="flex flex-col gap-3">
      <span className="text-xs font-medium text-foreground/80">{t('settings.paSplitTitle')}</span>
      {rows.map((row) => (
        <div key={row.id} className="grid gap-2 rounded border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{t('settings.paSplitLineAmount')}</span>
            <input
              type="number"
              inputMode="decimal"
              value={row.amount}
              onChange={(e) => update(row.id, { amount: e.target.value })}
              className={`${control} tabular-nums`}
            />
          </label>
          <PaymentAccountSelect
            request={request}
            booksCurrency={booksCurrency}
            booksAmount={row.amount}
            label={accountLabel}
            selectedId={splitAccountId(row)}
            saved={row.initialSelection?.paymentAccountId ? {
              id: row.initialSelection.paymentAccountId,
              currency: row.initialSelection.accountCurrency ?? '',
              nativeAmount: row.initialSelection.accountAmount ?? '',
              rate: row.initialSelection.exchangeRate ?? '',
            } : undefined}
            onUserSelect={(accountId) => update(row.id, { accountId, selection: null, error: accountId ? t('settings.paAccountChecking') : null })}
            onChange={(selection, error, account) => {
              onChange((current) => {
                const live = current.find((r) => r.id === row.id);
                if (!live || splitAccountId(live) !== splitAccountId(row) || live.amount !== row.amount) return current;
                return patchSplitRow(current, row.id, { selection, error, method: account?.accountType, label: account?.displayName });
              });
            }}
          />
          <button
            type="button"
            className={button}
            disabled={rows.length <= 2}
            onClick={() => onChange((current) => current.filter((r) => r.id !== row.id))}
          >
            {t('settings.paSplitRemoveLine')}
          </button>
          {row.error && <p role="alert" className="text-xs text-destructive sm:col-span-3">{row.error}</p>}
        </div>
      ))}
      <div>
        <button type="button" className={button} disabled={rows.length >= 50} onClick={() => onChange((current) => [...current, newSplitRow()])}>
          {t('settings.paSplitAddLine')}
        </button>
      </div>
    </div>
  );
}
