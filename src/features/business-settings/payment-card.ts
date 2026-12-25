/** Slice 07B — WhatsApp payment card. The owner chooses which accounts
 * go on the card each time (approved default #7); enabled accounts with
 * include_in_payment_messages are pre-ticked. Nothing is sent
 * automatically — the card opens in the owner's own WhatsApp / clipboard. */

export interface PaymentCardAccount {
  id: string;
  accountType: string;
  displayName: string;
  accountTitle: string | null;
  providerName: string | null;
  accountNumber: string | null;
  iban: string | null;
  walletNumber: string | null;
  currency: string;
  isEnabled: boolean;
  archivedAt: string | null;
  includeInPaymentMessages: boolean;
}

/** Pre-ticked set: enabled, unarchived, opted into payment messages. */
export function preTickedAccountIds(accounts: PaymentCardAccount[]): string[] {
  return accounts
    .filter((a) => a.isEnabled && !a.archivedAt && a.includeInPaymentMessages)
    .map((a) => a.id);
}

const TYPE_LABEL: Record<string, string> = {
  bank: "Bank", easypaisa: "Easypaisa", jazzcash: "JazzCash", other: "Account", cash: "Cash",
};

export function buildPaymentCardText(
  businessName: string,
  accounts: PaymentCardAccount[],
  selectedIds: string[],
): string {
  // Disabled accounts never go on the card, even if a stale selection
  // still holds their id; unticking everything yields no account lines
  // (never a silent "Cash" fallback the owner did not choose).
  const chosen = accounts.filter((a) => selectedIds.includes(a.id) && a.isEnabled && !a.archivedAt);
  const lines: string[] = [];
  if (businessName.trim()) lines.push(businessName.trim());
  lines.push("Payment details:");
  for (const a of chosen) {
    const label = [TYPE_LABEL[a.accountType] ?? "Account", a.providerName].filter(Boolean).join(" — ");
    lines.push("");
    lines.push(`${label}: ${a.displayName}`);
    if (a.accountTitle) lines.push(`Title: ${a.accountTitle}`);
    if (a.walletNumber) lines.push(`Number: ${a.walletNumber}`);
    if (a.accountNumber) lines.push(`Account: ${a.accountNumber}`);
    if (a.iban) lines.push(`IBAN: ${a.iban}`);
    lines.push(`Currency: ${a.currency}`);
  }
  return lines.join("\n");
}

/** Share-picker link (no fixed recipient): owner picks the chat. */
export function buildPaymentCardShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
