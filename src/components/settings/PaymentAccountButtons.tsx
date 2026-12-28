'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useRegional } from '@/components/regional/RegionalProvider';
import { parsePostingSelection, type PostingSelection } from '@/features/business-settings/payment-posting';
import { markPosPaymentEnter } from '@/components/invoices/entry-navigation';

/** POS payment options as buttons, never a dropdown (Umair review
 * 2026-12-27): Cash, Card and every enabled Business Settings account
 * (Bank/Easypaisa/JazzCash/Other) sit side by side. Arrow keys move
 * between the buttons, Enter selects the focused one and advances
 * (onConfirm), so the whole payment step is keyboard-only. Foreign
 * accounts still ask native amount + that day's rate, never silently
 * converted. Employee masked pick-list comes from the API as before. */

interface Selectable {
  id: string; accountType: string; displayName: string; currency: string;
  maskedIdentifier?: string | null; isEnabled?: boolean; archivedAt?: string | null;
}
export type PaymentOptionKind = 'cash' | 'card' | 'account' | 'split';
type Props = {
  request: (url: string, init?: RequestInit) => Promise<Response>;
  booksCurrency: string;
  booksAmount: string;
  /** Selected option key: 'cash', 'card', or an account id. */
  selectedKey: string;
  includeCard?: boolean;
  /** Extra trailing option (Split across accounts) in the same arrow flow. */
  splitLabel?: string;
  onPick: (kind: PaymentOptionKind, accountId: string) => void;
  /** Enter on an option: selection is applied, then advance (cash
   * received / next split line / Pay & Save). Split opens instead. */
  onConfirm?: (kind: PaymentOptionKind, accountId: string) => void;
  onChange: (selection: PostingSelection | null, error: string | null, account?: Selectable) => void;
  saved?: PostingSelection | null;
  label?: string;
};

const control = 'min-h-11 w-full min-w-0 rounded border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PaymentAccountButtons({ request, booksCurrency, booksAmount, selectedKey, includeCard = false, splitLabel, onPick, onConfirm, onChange, label, saved }: Props) {
  const { t } = useRegional();
  const [accounts, setAccounts] = useState<Selectable[]>([]);
  const [pending, setPending] = useState(true);
  const [nativeAmount, setNativeAmount] = useState(saved?.accountAmount ?? '');
  const [rate, setRate] = useState(saved?.exchangeRate ?? '');
  const lastEmitted = useRef<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    request('/api/identity/organization/payment-accounts')
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live || !res.ok) return;
        const rows = (data.accounts ?? []) as Selectable[];
        setAccounts(rows.filter((a) => a.isEnabled !== false && !a.archivedAt));
      })
      .catch(() => { /* Cash/Card remain available */ })
      .finally(() => { if (live) setPending(false); });
    return () => { live = false; };
  }, [request]);

  const selected = accounts.find((a) => a.id === selectedKey) ?? null;
  const foreign = !!selected && selected.currency.toUpperCase() !== booksCurrency.toUpperCase();

  useEffect(() => {
    const emit = (selection: PostingSelection | null, error: string | null) => {
      const key = JSON.stringify([selectedKey, selection, error, selected?.accountType, selected?.displayName]);
      if (lastEmitted.current === key) return;
      lastEmitted.current = key;
      onChange(selection, error, selected ?? undefined);
    };
    if (!selected) {
      emit(null, selectedKey === 'cash' || selectedKey === 'card' ? null
        : t(pending ? 'settings.paAccountChecking' : 'settings.paSavedAccountUnavailable'));
      return;
    }
    if (saved?.paymentAccountId === selected.id && saved.accountCurrency !== selected.currency) {
      emit(null, t('settings.paSavedAccountUnavailable'));
      return;
    }
    const parsed = parsePostingSelection(
      { paymentAccountId: selected.id, accountCurrency: selected.currency, accountAmount: foreign ? nativeAmount : booksAmount, exchangeRate: foreign ? rate : '1' },
      selected.currency, booksCurrency,
    );
    if ('error' in parsed) emit(null, parsed.error);
    else emit(parsed.value, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, nativeAmount, rate, booksAmount, booksCurrency, accounts, pending, saved, t]);

  const options: Array<{ key: string; kind: PaymentOptionKind; accountId: string; text: string }> = [
    { key: 'cash', kind: 'cash', accountId: '', text: t('sell.paymentCash') },
    ...(includeCard ? [{ key: 'card', kind: 'card' as const, accountId: '', text: t('sell.paymentCard') }] : []),
    ...accounts.map((a) => ({ key: a.id, kind: 'account' as const, accountId: a.id, text: `${a.displayName}${a.maskedIdentifier ? ` ${a.maskedIdentifier}` : ''} · ${a.currency}` })),
    ...(splitLabel ? [{ key: 'split', kind: 'split' as const, accountId: '', text: splitLabel }] : []),
  ];

  const pick = (option: (typeof options)[number]) => {
    if (option.key !== selectedKey) { setNativeAmount(''); setRate(''); }
    onPick(option.kind, option.accountId);
  };
  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      // Split lines: Up/Down move between lines (then Add line /
      // Cancel), Left/Right move between this line's accounts.
      const row = event.currentTarget.closest('[data-split-row]');
      if (row && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-split-row]')).filter((el) => el.getClientRects().length > 0);
        const rowIndex = rows.indexOf(row as HTMLElement);
        const targetRow = rows[rowIndex + (event.key === 'ArrowDown' ? 1 : -1)];
        if (targetRow) {
          const targetButtons = Array.from(targetRow.querySelectorAll<HTMLButtonElement>('[data-pay-option]'));
          (targetButtons[index] ?? targetButtons[0])?.focus();
          return;
        }
        if (event.key === 'ArrowDown') {
          (document.querySelector<HTMLButtonElement>('[data-split-add-line]') ?? document.querySelector<HTMLButtonElement>('[data-split-cancel]'))?.focus();
          return;
        }
      }
      if (!row && event.key === 'ArrowDown') {
        const discount = document.querySelector<HTMLElement>('#pos-invoice-discount-type');
        if (discount && discount.getClientRects().length > 0) { discount.focus(); return; }
      }
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const buttons = Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('[data-pay-option]') ?? []);
      buttons[(index + delta + buttons.length) % buttons.length]?.focus();
      return;
    }
    if (event.key !== 'Enter') return;
    // Enter only selects + advances focus, never saves: stop the native
    // button activation, and stamp the press so Pay & Save (which this
    // Enter may focus) ignores a same-press keyboard click/keyup.
    event.preventDefault(); event.stopPropagation();
    markPosPaymentEnter();
    const option = options[index];
    pick(option);
    onConfirm?.(option.kind, option.accountId);
  };
  const handleKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); event.stopPropagation();
  };

  return (
    <div className="flex flex-col gap-2">
      {label && <span className="text-xs font-medium text-foreground/80">{label}</span>}
      <div ref={groupRef} role="group" aria-label={label ?? t('sell.paymentType')} className="flex flex-wrap gap-2">
        {options.map((option, index) => {
          const active = option.key === selectedKey;
          return (
            <button key={option.key} type="button" data-pay-option={option.key} aria-pressed={active}
              onClick={() => pick(option)} onKeyDown={(e) => handleKeyDown(index, e)} onKeyUp={handleKeyUp}
              className={`min-h-12 flex-1 basis-28 rounded-lg px-4 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-primary text-primary-foreground' : 'border border-input bg-background text-foreground hover:bg-muted/40'}`}>
              {option.text}
            </button>
          );
        })}
      </div>
      {foreign && selected && (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{t('settings.paNativeAmount').replace('{currency}', selected.currency)}</span>
            <input type="number" inputMode="decimal" data-pay-native value={nativeAmount} onChange={(e) => setNativeAmount(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.closest('div')?.parentElement?.querySelector<HTMLInputElement>('[data-pay-rate]')?.focus(); }} className={control} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-foreground/80">
            <span>{t('settings.paExchangeRate')}</span>
            <input type="number" inputMode="decimal" data-pay-rate value={rate} onChange={(e) => setRate(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; e.preventDefault(); e.stopPropagation(); markPosPaymentEnter(); onConfirm?.(selected ? 'account' : 'cash', selected?.id ?? ''); }} className={control} />
          </label>
        </div>
      )}
    </div>
  );
}
