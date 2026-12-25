/** Slice 06A — Payment Accounts: pure validation shared by API + tests.
 * Account management only; posting wiring is 06B+.
 * Codex review R01–R12 incorporated (23 Dec 2026). */
import { currencies, isCurrency, type Currency } from "@/lib/regional/settings";

/** 'cash' is reserved in the model (R05) but never user-created in 06A:
 * cash stays the built-in drawer/payment mechanism, no duplicate ledger. */
export const PAYMENT_ACCOUNT_TYPES = ["cash", "bank", "easypaisa", "jazzcash", "other"] as const;
export type PaymentAccountType = (typeof PAYMENT_ACCOUNT_TYPES)[number];
export const CREATABLE_PAYMENT_ACCOUNT_TYPES = ["bank", "easypaisa", "jazzcash", "other"] as const;

/** R10 monetary classification for books-currency conversion:
 * opening balance + currency are native denomination (Preserve — a PKR
 * account stays PKR 50,000 when books switch to EUR); identifiers are
 * Exclude. The conversion function must never touch this table. */
export const PAYMENT_ACCOUNT_MONETARY_CLASSIFICATION = {
  "payment_accounts.opening_balance": "preserve-native",
  "payment_accounts.currency": "preserve-native",
  "payment_accounts.account_number": "exclude-identifier",
  "payment_accounts.iban": "exclude-identifier",
  "payment_accounts.wallet_number": "exclude-identifier",
} as const;

export interface PaymentAccountInput {
  accountType: PaymentAccountType;
  displayName: string;
  accountTitle: string | null;
  providerName: string | null;
  accountNumber: string | null;
  iban: string | null;
  walletNumber: string | null;
  currency: Currency;
  /** Exact decimal string at the currency's precision — never a float. */
  openingBalance: string;
  openingBalanceAsOf: string;
  isEnabled: boolean;
  includeInPaymentMessages: boolean;
}

const ALLOWED_KEYS = new Set([
  "accountType", "displayName", "accountTitle", "providerName",
  "accountNumber", "iban", "walletNumber", "currency",
  "openingBalance", "openingBalanceAsOf", "isEnabled", "includeInPaymentMessages",
  "id", "expectedUpdatedAt", "action",
]);

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function parseOpeningBalance(raw: unknown, currency: Currency): string | null {
  if (raw === undefined || raw === null || raw === "") return "0";
  const text = typeof raw === "number" ? String(raw) : clean(raw, 24);
  if (!/^-?\d{1,13}(\.\d+)?$/.test(text)) return null;
  const digits = currencies[currency].digits;
  const frac = text.split(".")[1] ?? "";
  if (frac.length > digits) return null;
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const normalized = `${text.startsWith("-") ? "-" : ""}${whole.replace(/^0+(?=\d)/, "")}${
    digits > 0 ? `.${fraction.padEnd(digits, "0")}` : ""
  }`;
  return /^-0(\.0+)?$/.test(normalized) ? normalized.slice(1) : normalized;
}

function validDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** Unknown keys (browser-supplied organization_id/role) are rejected. */
export function parsePaymentAccountInput(
  body: unknown,
  fallbackCurrency: string,
  today: string,
): { value: PaymentAccountInput } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid account." };
  const b = body as Record<string, unknown>;
  for (const key of Object.keys(b)) {
    if (!ALLOWED_KEYS.has(key)) return { error: `Unexpected field: ${key}` };
  }
  const accountType = clean(b.accountType, 20).toLowerCase();
  if (!(PAYMENT_ACCOUNT_TYPES as readonly string[]).includes(accountType)) {
    return { error: "Choose an account type." };
  }
  if (accountType === "cash") {
    return { error: "Cash is built in — it does not need a payment account." };
  }
  const type = accountType as PaymentAccountType;
  const displayName = clean(b.displayName, 80);
  if (!displayName) return { error: "Account name is required." };

  const isWallet = type === "easypaisa" || type === "jazzcash";
  const walletNumber = clean(b.walletNumber, 24) || null;
  const accountNumber = clean(b.accountNumber, 40) || null;
  const iban = clean(b.iban, 40).replace(/\s+/g, "").toUpperCase() || null;
  if (isWallet) {
    if (!walletNumber) return { error: "Wallet mobile number is required." };
    if (!/^\+?[0-9][0-9\s-]{6,20}$/.test(walletNumber)) return { error: "Enter a valid wallet mobile number." };
    if (iban || accountNumber) return { error: "Wallet accounts use the mobile number, not IBAN/account number." };
  } else if (walletNumber) {
    return { error: "Wallet number is only for Easypaisa/JazzCash accounts." };
  }
  if (iban && !/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return { error: "Enter a valid IBAN." };

  const currencyRaw = (clean(b.currency, 10) || (isWallet ? "PKR" : fallbackCurrency)).toUpperCase();
  if (!isCurrency(currencyRaw)) return { error: "Choose a supported currency." };
  const currency = currencyRaw;

  const openingBalance = parseOpeningBalance(b.openingBalance, currency);
  if (openingBalance === null) return { error: `Opening balance must be an exact ${currency} amount.` };
  const openingBalanceAsOf = clean(b.openingBalanceAsOf, 10) || today;
  if (!validDate(openingBalanceAsOf)) return { error: "Opening balance date is invalid." };
  if (openingBalanceAsOf > today) return { error: "Opening balance date cannot be in the future." };

  return {
    value: {
      accountType: type,
      displayName,
      accountTitle: clean(b.accountTitle, 120) || null,
      providerName: clean(b.providerName, 80) || null,
      accountNumber,
      iban,
      walletNumber,
      currency,
      openingBalance,
      openingBalanceAsOf,
      isEnabled: b.isEnabled !== false,
      includeInPaymentMessages: b.includeInPaymentMessages !== false,
    },
  };
}

export function maskIdentifier(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return value.length <= 4 ? "••••" : `••••${value.slice(-4)}`;
}

/** R03 employee contract: pick-list only — no balance, no full identifiers. */
export function toSelectableAccount(row: Record<string, unknown>) {
  return {
    id: row.id,
    accountType: row.account_type,
    displayName: row.display_name,
    currency: row.currency,
    maskedIdentifier: maskIdentifier(row.wallet_number ?? row.iban ?? row.account_number),
  };
}

/** R03 owner contract: explicit fields, never the raw row. */
export function toOwnerAccount(row: Record<string, unknown>) {
  return {
    id: row.id,
    accountType: row.account_type,
    displayName: row.display_name,
    accountTitle: row.account_title ?? null,
    providerName: row.provider_name ?? null,
    accountNumber: row.account_number ?? null,
    iban: row.iban ?? null,
    walletNumber: row.wallet_number ?? null,
    currency: row.currency,
    openingBalance: row.opening_balance,
    openingBalanceAsOf: row.opening_balance_as_of,
    isEnabled: row.is_enabled,
    archivedAt: row.archived_at ?? null,
    includeInPaymentMessages: row.include_in_payment_messages !== false,
    displayOrder: row.display_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
