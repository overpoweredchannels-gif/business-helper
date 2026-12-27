'use client';
import { useRegional } from '@/components/regional/RegionalProvider';
import type { PostingSelection } from '@/features/business-settings/payment-posting';
import { PaymentAccountSelect } from './PaymentAccountSelect';

/** Slice 06E — split tender rows for customer/supplier payments
 * (approved default #1: split payments allowed). Each row is one
 * payment: an amount plus the account it moved through (Cash default,
 * employee masked pick-list, foreign native + rate — all inherited from
 * PaymentAccountSelect). The parent validates the exact sum against the
 * payment total with validateSplitLines and submits one payment per row. */

export interface SplitRow {
  id: string;
  amount: string;
  selection: PostingSelection | null;
  error: string | null;
}

export function newSplitRow(amount = ''): SplitRow {
  return { id: crypto.randomUUID(), amount, selection: null, error: null };
}

type Props = {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  booksCurrency: string;
  rows: SplitRow[];
  onChange: (rows: SplitRow[]) => void;
  /** Money-out forms pass the "Paid from account" label. */
  accountLabel?: string;
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const button = 'min-h-11 rounded border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function SplitPaymentRows({ request, booksCurrency, rows, onChange, accountLabel }: Props) {
  const { t } = useRegional();
  const update = (id: string, patch: Partial<SplitRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));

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
            selectedId={row.selection?.paymentAccountId ?? ''}
            onUserSelect={(id) => { if (!id) update(row.id, { selection: null, error: null }); }}
            onChange={(selection, error) => {
              if (row.selection !== selection || row.error !== error) {
                update(row.id, { selection, error });
              }
            }}
          />
          <button
            type="button"
            className={button}
            disabled={rows.length <= 1}
            onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
          >
            {t('settings.paSplitRemoveLine')}
          </button>
          {row.error && <p role="alert" className="text-xs text-destructive sm:col-span-3">{row.error}</p>}
        </div>
      ))}
      <div>
        <button type="button" className={button} onClick={() => onChange([...rows, newSplitRow()])}>
          {t('settings.paSplitAddLine')}
        </button>
      </div>
    </div>
  );
}
