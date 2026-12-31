// Umair direction 31 Dec 2026: a duplicate purchase expense is never
// hard-blocked. If the same invoice already has the same expense
// (type + amount, and notes when notes are entered), show a popup:
// OK adds it again, Cancel does not create it.
export type ExpenseLike = {
  expense_type?: string | null;
  amount?: number | string | null;
  notes?: string | null;
  purchase_transaction_id?: string | null;
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

export function isSamePurchaseExpense(existing: ExpenseLike, candidate: ExpenseLike): boolean {
  if (norm(existing.expense_type) !== norm(candidate.expense_type)) return false;
  if (Number(existing.amount) !== Number(candidate.amount)) return false;
  // Notes only distinguish when the new entry actually carries notes.
  if (norm(candidate.notes) && norm(existing.notes) !== norm(candidate.notes)) return false;
  return true;
}

export function findDuplicatePurchaseExpense<T extends ExpenseLike>(
  existing: T[],
  candidate: ExpenseLike,
  purchaseTransactionId?: string | null,
): T | undefined {
  return existing.find(
    (e) =>
      (!purchaseTransactionId || e.purchase_transaction_id === purchaseTransactionId) &&
      isSamePurchaseExpense(e, candidate),
  );
}

export function duplicateExpensePopupText(candidate: ExpenseLike, amountLabel: string): string {
  return `You have already added this expense to this purchase invoice: ${candidate.expense_type ?? "Expense"} — ${amountLabel}. Add it again?\n\nOK = add again. Cancel = do not create it.`;
}

// Returns true when the expense may be created: no duplicate, or the
// user pressed OK on the popup. Cancel returns false (not created).
export function confirmDuplicatePurchaseExpense(
  existing: ExpenseLike[],
  candidate: ExpenseLike,
  purchaseTransactionId: string | null | undefined,
  amountLabel: string,
  confirmFn: (message: string) => boolean,
): boolean {
  if (!findDuplicatePurchaseExpense(existing, candidate, purchaseTransactionId)) return true;
  return confirmFn(duplicateExpensePopupText(candidate, amountLabel));
}

// Inline purchase expense lines: identical lines inside one new
// purchase get the same popup. OK keeps every line; Cancel drops the
// duplicate copies and keeps the first, so the purchase still saves.
export function resolveInlineDuplicateExpenseLines<T extends ExpenseLike>(
  lines: T[],
  amountLabel: (line: T) => string,
  confirmFn: (message: string) => boolean,
): T[] {
  const kept: T[] = [];
  for (const line of lines) {
    const duplicate = kept.some((k) => isSamePurchaseExpense(k, line));
    if (duplicate && !confirmFn(duplicateExpensePopupText(line, amountLabel(line)))) {
      continue;
    }
    kept.push(line);
  }
  return kept;
}
