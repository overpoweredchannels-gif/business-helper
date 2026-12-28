'use client';
import { useRegional } from '@/components/regional/RegionalProvider';
import type { PostingSelection } from '@/features/business-settings/payment-posting';
import { PaymentAccountSelect } from './PaymentAccountSelect';
import { PaymentAccountButtons } from './PaymentAccountButtons';

/** Slice 06E — split tender rows for customer/supplier payments
 * (approved default #1: split payments allowed). Each row is one
 * payment: an amount plus the account it moved through (Cash default,
 * employee masked pick-list, foreign native + rate — all inherited from
 * PaymentAccountSelect). The parent validates the exact sum against the
 * payment total with validateSplitLines and submits one payment per row. */

export interface SplitRow {
  id: string;
  amount: string;
  /** Chosen account id ('' = Cash), kept apart from `selection`: the
   * parsed selection is null while the amount is empty/invalid or a
   * foreign native amount/rate is still blank, and deriving the picker
   * value from it snapped the picker back to Cash. */
  accountId?: string;
  selection: PostingSelection | null;
  error: string | null;
}

export function newSplitRow(amount = ''): SplitRow {
  return { id: crypto.randomUUID(), amount, accountId: '', selection: null, error: null };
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
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const button = 'min-h-11 rounded border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Patch one row against the CURRENT rows (see Props.onChange). */
export function patchSplitRow(rows: SplitRow[], id: string, patch: Partial<SplitRow>): SplitRow[] {
  return rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
}

export function SplitPaymentRows({ request, booksCurrency, rows, onChange, accountLabel, buttons = false, includeCredit = false }: Props) {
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

  return (
    <div className="flex flex-col gap-3">
      <span className="text-xs font-medium text-foreground/80">{t('settings.paSplitTitle')}</span>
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
              selectedKey={(row.accountId ?? row.selection?.paymentAccountId) || 'cash'}
              onPick={(_kind, id) => update(row.id, id ? { accountId: id } : { accountId: '', selection: null, error: null })}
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
              onChange={(selection, error) => {
                onChange((current) => {
                  const live = current.find((r) => r.id === row.id);
                  if (!live || (live.selection === selection && live.error === error)) return current;
                  return patchSplitRow(current, row.id, { selection, error });
                });
              }}
            />
            {includeCredit && <button type="button" data-pay-option="credit" data-split-credit={row.id} aria-pressed={row.accountId === 'credit'} className={button + (row.accountId === 'credit' ? ' border-primary bg-primary text-primary-foreground' : '')} onClick={() => update(row.id, { accountId: 'credit', selection: null, error: null })} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); update(row.id, { accountId: 'credit', selection: null, error: null }); const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')); const idx = amounts.findIndex((el) => el.dataset.splitAmount === row.id); const next = amounts[idx + 1]; if (next) { next.focus(); next.select(); } else document.querySelector<HTMLElement>('#pos-invoice-discount-type')?.focus(); }}>{t('sell.paymentCredit')}</button>}
            </div>
          ) : (
          <PaymentAccountSelect
              request={request}
              booksCurrency={booksCurrency}
              booksAmount={row.amount}
              label={accountLabel}
              selectedId={row.accountId ?? row.selection?.paymentAccountId ?? ''}
              onUserSelect={(id) => update(row.id, id ? { accountId: id } : { accountId: '', selection: null, error: null })}
              onChange={(selection, error) => {
                onChange((current) => {
                  const live = current.find((r) => r.id === row.id);
                  if (!live || (live.selection === selection && live.error === error)) return current;
                  return patchSplitRow(current, row.id, { selection, error });
                });
              }}
            />
          )}
          <button
            type="button"
            className={button}
            disabled={rows.length <= 1}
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
        <button type="button" data-split-add-line className={button} onKeyDown={buttons ? (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-split-cancel]')?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); const amounts = Array.from(document.querySelectorAll<HTMLInputElement>('[data-split-amount]')); amounts[amounts.length - 1]?.focus(); } } : undefined} onClick={() => { const row = newSplitRow(); onChange((current) => [...current, row]); if (buttons) focusAmount(row.id); }}>
          {t('settings.paSplitAddLine')}
        </button>
      </div>
    </div>
  );
}
