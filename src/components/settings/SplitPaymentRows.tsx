'use client';
import { useRegional } from '@/components/regional/RegionalProvider';
import { validateSplitLines, type PostingSelection } from '@/features/business-settings/payment-posting';
import { invoicePaymentPart } from '@/lib/payments/invoice-payment-parts';
import type { Currency } from '@/lib/regional/settings';
import type { MiniTab } from '@/lib/sales/mini-tabs';
import { PaymentAccountSelect } from './PaymentAccountSelect';
import { PaymentAccountButtons } from './PaymentAccountButtons';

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

export const UNSELECTED_SPLIT_ACCOUNT = 'unselected';

/** Live split warnings for the form: duplicate account lines and how
 * the entered lines compare with the bill/payment total. Amounts are
 * compared in minor units so 0.1 + 0.2 style drift never warns. */
export function splitPaymentWarnings(rows: SplitRow[], totalAmount?: string) {
  const accounts = rows.map(row => splitAccountId(row)).filter(id => id !== UNSELECTED_SPLIT_ACCOUNT);
  const duplicateAccount = accounts.some((id, i) => accounts.indexOf(id) !== i);
  const total = totalAmount !== undefined && /^\d{1,12}(\.\d{1,2})?$/.test(totalAmount.trim())
    ? Math.round(Number(totalAmount) * 100) : null;
  const entered = rows.reduce((sum, row) =>
    /^\d{1,12}(\.\d{1,2})?$/.test(row.amount.trim()) ? sum + Math.round(Number(row.amount) * 100) : sum, 0);
  const difference = total === null ? null : total - entered;
  return { duplicateAccount, difference };
}

export function saleSplitParts(rows: SplitRow[], total: string, currency: Currency) {
  const check = validateSplitLines(total, rows.map(row => ({ booksAmount: row.amount })), currency);
  const error = (rows.some(row => splitAccountId(row) === UNSELECTED_SPLIT_ACCOUNT)
      ? 'Choose an account for every split line.' : null)
    ?? rows.find(row => row.error)?.error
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

export function newSplitRow(amount = '', selection: PostingSelection | null = null, accountId?: string): SplitRow {
  return { id: crypto.randomUUID(), amount, selection, error: null, accountId: accountId ?? selection?.paymentAccountId ?? '', initialSelection: selection };
}

/** A fresh extra split line starts with NO account chosen (never a
 * second silent Cash line); the user picks where that part went. */
export function newUnselectedSplitRow(): SplitRow {
  return newSplitRow('', null, UNSELECTED_SPLIT_ACCOUNT);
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
  /** POS: account options as buttons with arrow/Enter flow, no dropdown. */
  buttons?: boolean;
  /** Wholesale POS: a row may be Credit (customer record, invoice ref). */
  includeCredit?: boolean;
  /** Bill/payment total the lines must add up to, for the live
   * remaining/over warning. Omit to hide the total warning. */
  totalAmount?: string;
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const button = 'min-h-11 rounded border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Patch one row against the CURRENT rows (see Props.onChange). */
export function patchSplitRow(rows: SplitRow[], id: string, patch: Partial<SplitRow>): SplitRow[] {
  return rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
}

export function SplitPaymentRows({ request, booksCurrency, rows, onChange, accountLabel, buttons = false, includeCredit = false, totalAmount }: Props) {
  const { t } = useRegional();
  const update = (id: string, patch: Partial<SplitRow>) =>
    onChange((current) => patchSplitRow(current, id, patch));
  // Focus a split amount after React commits the row change (add/remove/
  // open); retry once so a slow commit never drops focus to the body.
  const focusAmount = (id: string) => {
    const go = () => {
      const el = document.querySelector<HTMLInputElement>(`[data-split-amount="${id}"]`);
      if (el && el.getClientRects().length > 0) { el.focus(); el.select(); return true; }
      return false;
    };
    requestAnimationFrame(() => { if (!go()) setTimeout(go, 60); });
  };

  const pick = (row: SplitRow, accountId: string) => {
    if (accountId === splitAccountId(row)) return;
    update(row.id, { accountId, selection: null, initialSelection: null, method: undefined, label: undefined,
      error: accountId && accountId !== UNSELECTED_SPLIT_ACCOUNT ? t('settings.paAccountChecking') : null });
  };
  const parsed = (row: SplitRow) => (selection: PostingSelection | null, error: string | null,
    account?: { accountType: string; displayName: string }) => {
    onChange(current => {
      const live = current.find(r => r.id === row.id);
      if (!live || splitAccountId(live) !== splitAccountId(row) || live.amount !== row.amount) return current;
      return patchSplitRow(current, row.id, { selection, error, method: account?.accountType, label: account?.displayName });
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <span className="text-xs font-medium text-foreground/80">{t('settings.paSplitTitle')}</span>
      {(() => {
        const warnings = splitPaymentWarnings(rows, totalAmount);
        const money = (minor: number) => `${booksCurrency} ${(Math.abs(minor) / 100).toFixed(2)}`;
        return <>
          {warnings.duplicateAccount && <p role="alert" data-split-duplicate-warning className="text-xs font-medium text-warning">{t('settings.paSplitDuplicate')}</p>}
          {warnings.difference !== null && (warnings.difference === 0
            ? <p role="status" data-split-total-status className="text-xs font-medium text-success">{t('settings.paSplitExact')}</p>
            : <p role="alert" data-split-total-status className="text-xs font-medium text-warning">{t(warnings.difference > 0 ? 'settings.paSplitRemaining' : 'settings.paSplitOver').replace('{amount}', money(warnings.difference))}</p>)}
        </>;
      })()}
      {rows.map((row) => (
        <div key={row.id} data-split-row={row.id} className="grid gap-2 rounded border border-border p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{t('settings.paSplitLineAmount')}</span>
            <input
              type="number"
              inputMode="decimal"
              data-split-amount={row.id}
              value={row.amount}
              onChange={(e) => update(row.id, { amount: e.target.value })}
              onKeyDown={buttons ? (e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault(); e.stopPropagation();
                  const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')).filter((el) => el.getClientRects().length > 0);
                  const idx = amounts.findIndex((el) => el.dataset.splitAmount === row.id);
                  const next = amounts[idx + (e.key === 'ArrowDown' ? 1 : -1)];
                  if (next) { next.focus(); next.select(); return; }
                  if (e.key === 'ArrowDown') (document.querySelector<HTMLButtonElement>('[data-split-add-line]') ?? document.querySelector<HTMLButtonElement>('[data-split-cancel]'))?.focus();
                  return;
                }
                if (e.key !== 'Enter') return;
                e.preventDefault(); e.stopPropagation();
                const wrap = e.currentTarget.closest('[data-split-row]');
                const target = wrap?.querySelector<HTMLButtonElement>('[data-pay-option][aria-pressed="true"]') ?? wrap?.querySelector<HTMLButtonElement>('[data-pay-option]');
                target?.focus();
              } : undefined}
              className={`${control} tabular-nums`}
            />
          </label>
          {buttons ? (
            <div className="flex flex-col gap-2"><PaymentAccountButtons
              request={request}
              booksCurrency={booksCurrency}
              booksAmount={row.amount}
              label={accountLabel}
              selectedKey={splitAccountId(row) === UNSELECTED_SPLIT_ACCOUNT ? UNSELECTED_SPLIT_ACCOUNT : splitAccountId(row) || 'cash'}
              saved={row.initialSelection}
              onPick={(_kind, id) => pick(row, id)}
              onConfirm={() => {
                // Enter on the account: next line's amount, or Pay & Save
                // after the last line — keyboard flow never needs the mouse.
                const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')).filter((el) => el.getClientRects().length > 0);
                const idx = amounts.findIndex((el) => el.dataset.splitAmount === row.id);
                const next = amounts[idx + 1];
                if (next) { next.focus(); next.select(); return; }
                // Last split line: Total Bill Discount next (payment
                // chosen first), its Enter saves. No discount field
                // (employee) falls back to Pay & Save.
                const discount = document.querySelector<HTMLElement>('#pos-invoice-discount-type');
                if (discount && discount.getClientRects().length > 0) { discount.focus(); return; }
                const pay = document.querySelector<HTMLButtonElement>('[data-pos-pay-save]');
                if (pay && !pay.disabled) { pay.focus(); return; }
                document.querySelector<HTMLButtonElement>(`[data-split-row="${row.id}"] [data-pay-option][aria-pressed="true"]`)?.focus();
              }}
              onChange={parsed(row)}
            />
            {includeCredit && <button type="button" data-pay-option="credit" data-split-credit={row.id} aria-pressed={row.accountId === 'credit'} className={button + (row.accountId === 'credit' ? ' border-primary bg-primary text-primary-foreground' : '')} onClick={() => update(row.id, { accountId: 'credit', selection: null, error: null })} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); update(row.id, { accountId: 'credit', selection: null, error: null }); const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')); const idx = amounts.findIndex((el) => el.dataset.splitAmount === row.id); const next = amounts[idx + 1]; if (next) { next.focus(); next.select(); } else document.querySelector<HTMLElement>('#pos-invoice-discount-type')?.focus(); }}>{t('sell.paymentCredit')}</button>}
            </div>
          ) : (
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
            onUserSelect={(id) => pick(row, id)}
            onChange={parsed(row)}
          />
          )}
          <button
            type="button"
            className={button}
            disabled={rows.length <= 2}
            data-split-remove={row.id}
            onKeyDown={buttons ? (e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault(); e.stopPropagation();
              const removes = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-split-remove]')).filter((el) => !el.disabled && el.getClientRects().length > 0);
              const idx = removes.indexOf(e.currentTarget);
              const next = removes[idx + (e.key === 'ArrowDown' ? 1 : -1)];
              if (next) { next.focus(); return; }
              if (e.key === 'ArrowDown') (document.querySelector<HTMLButtonElement>('[data-split-add-line]') ?? document.querySelector<HTMLButtonElement>('[data-split-cancel]'))?.focus();
            } : undefined}
            onClick={() => {
              const idx = rows.findIndex((r) => r.id === row.id);
              const neighbour = rows[idx - 1] ?? rows[idx + 1];
              onChange((current) => current.filter((r) => r.id !== row.id));
              if (buttons && neighbour) focusAmount(neighbour.id);
            }}
          >
            {t('settings.paSplitRemoveLine')}
          </button>
          {row.error && <p role="alert" className="text-xs text-destructive sm:col-span-3">{row.error}</p>}
        </div>
      ))}
      <div>
        <button type="button" data-split-add-line disabled={rows.length >= 50} className={button} onKeyDown={buttons ? (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-split-cancel]')?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')); amounts[amounts.length - 1]?.focus(); } } : undefined} onClick={() => { const row = newUnselectedSplitRow(); onChange((current) => [...current, row]); if (buttons) focusAmount(row.id); }}>
          {t('settings.paSplitAddLine')}
        </button>
      </div>
    </div>
  );
}
