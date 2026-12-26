// Purchase Management (Phase 1) — validation, the single source of truth for
// purchase order / purchase return input rules.
//
// Used by:
//   - client: src/app/page.tsx (PO create / receive, return create forms)
// The database mirrors these rules with CHECK constraints in
// src/lib/purchases/schema.sql — keep them in sync.

export const MAX_NOTES_LENGTH = 500;
export const MAX_REASON_LENGTH = 500;
export const MAX_BATCH_NUMBER_LENGTH = 100;
export const MAX_SUPPLIER_NAME_LENGTH = 150;
export const MAX_TEXT_FIELD_LENGTH = 100;

// Cash vs credit (2026-11-25, Rule 1): the purchase form offers exactly
// these two payment types, and the server rejects anything else (see
// validatePurchaseTransactionInput below). "cash" means paid at entry —
// the purchase itself is the payment, and no payable is ever created;
// "credit" (udhaar) means not yet paid, and only then does a payable
// show. Payment METHOD recording (bank transfer / Easypaisa / JazzCash /
// online) is a separate scope — there is no method field yet, so the
// form must not offer one it cannot store.
export const PURCHASE_PAYMENT_TYPE_OPTIONS: ReadonlyArray<"cash" | "credit"> = [
  "cash",
  "credit",
];
export const PURCHASE_PAYMENT_TYPE_DEFAULT = "cash" as const;

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export const normalizeOptionalText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const normalizeOptionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const normalizeOptionalDate = (value: unknown): string | null => {
  const text = normalizeOptionalText(value);
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return null;
  return text;
};

// ─── Expiry rule ────────────────────────────────────────────────────────────

// Today as a YYYY-MM-DD string (UTC, so the client and the server compute
// the same value for the same input).
export const todayIsoDate = (): string => new Date().toISOString().slice(0, 10);

// A batch expiry has already passed when it falls before the transaction's
// own date — the date the goods were received — or before today when the
// input carries no date. Dates are YYYY-MM-DD strings, so lexicographic
// comparison is chronological. An expiry date is optional everywhere in this
// codebase (see the `*Optional` labels in messages.ts), so a missing date is
// never an error here — only a date that is already past is rejected.
export const expiryAlreadyPassed = (expiryDate: string, referenceDate: string): boolean =>
  expiryDate < referenceDate;

// ─── Purchase orders ────────────────────────────────────────────────────────

export interface PurchaseOrderLineLike {
  product_id?: string | number | null;
  quantity?: string | number | null;
  unit_price?: string | number | null;
  batch_number?: string | null;
  expiry_date?: string | null;
}

export interface PurchaseOrderInputLike {
  supplier_id: string | null | undefined;
  order_date?: string | null;
  expected_date?: string | null;
  notes?: string | null;
  lines: PurchaseOrderLineLike[];
}

export function validatePurchaseOrderInput(input: PurchaseOrderInputLike): ValidationResult {
  const errors: string[] = [];

  if (!input.supplier_id) {
    errors.push("A supplier is required.");
  }

  const notes = normalizeOptionalText(input.notes);
  if (notes && notes.length > MAX_NOTES_LENGTH) {
    errors.push(`Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`);
  }

  const orderDate = normalizeOptionalDate(input.order_date);
  if (input.order_date && !orderDate) {
    errors.push("Order date is not a valid date.");
  }

  const expectedDate = normalizeOptionalDate(input.expected_date);
  if (input.expected_date && !expectedDate) {
    errors.push("Expected date is not a valid date.");
  }

  if (orderDate && expectedDate && expectedDate < orderDate) {
    errors.push("Expected date cannot be before the order date.");
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    errors.push("Add at least one product line.");
  } else {
    // A batch ordered with an expiry already past on the order date can
    // never be good stock — reject it here (the only enforcement point: PO
    // creation writes directly to Supabase from the client).
    const referenceDate = orderDate ?? todayIsoDate();
    input.lines.forEach((line, index) => {
      const label = `Line ${index + 1}`;
      if (!line.product_id) {
        errors.push(`${label}: select a product.`);
      }
      const quantity = normalizeOptionalNumber(line.quantity);
      if (quantity === null || quantity <= 0) {
        errors.push(`${label}: quantity must be greater than zero.`);
      }
      const unitPrice = normalizeOptionalNumber(line.unit_price);
      if (unitPrice === null || unitPrice <= 0) {
        errors.push(`${label}: unit price must be greater than zero.`);
      }
      const batch = normalizeOptionalText(line.batch_number);
      if (batch && batch.length > MAX_BATCH_NUMBER_LENGTH) {
        errors.push(`${label}: batch number is too long.`);
      }
      const expiry = normalizeOptionalDate(line.expiry_date);
      if (line.expiry_date && !expiry) {
        errors.push(`${label}: expiry date is not a valid date.`);
      } else if (expiry && expiryAlreadyPassed(expiry, referenceDate)) {
        errors.push(`${label}: expiry date has already passed.`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

// ─── Purchase order receiving ───────────────────────────────────────────────

export interface ReceiveLineLike {
  product_id?: string | number | null;
  /** Remaining (not yet received) quantity on the PO line. */
  remaining?: string | number | null;
  receive_quantity?: string | number | null;
  unit_price?: string | number | null;
  batch_number?: string | null;
  expiry_date?: string | null;
}

export function validateReceiveQuantities(lines: ReceiveLineLike[]): ValidationResult {
  const errors: string[] = [];

  if (!Array.isArray(lines) || lines.length === 0) {
    errors.push("Nothing to receive — add at least one product line.");
    return { ok: false, errors };
  }

  let anyReceiving = false;
  lines.forEach((line, index) => {
    const label = `Line ${index + 1}`;
    const receiveQuantity = normalizeOptionalNumber(line.receive_quantity);
    if (receiveQuantity === null || receiveQuantity <= 0) return;
    anyReceiving = true;
    const remaining = normalizeOptionalNumber(line.remaining) ?? 0;
    if (receiveQuantity > remaining) {
      errors.push(`${label}: receive quantity cannot exceed the remaining quantity (${remaining}).`);
    }
    const unitPrice = normalizeOptionalNumber(line.unit_price);
    if (unitPrice === null || unitPrice <= 0) {
      errors.push(`${label}: unit price must be greater than zero.`);
    }
    // Rows that are not being received are skipped above, so a stale date on
    // an untouched row never blocks the receipt. A receipt happens today,
    // so the reference date is today.
    const batch = normalizeOptionalText(line.batch_number);
    if (batch && batch.length > MAX_BATCH_NUMBER_LENGTH) {
      errors.push(`${label}: batch number is too long.`);
    }
    const expiry = normalizeOptionalDate(line.expiry_date);
    if (line.expiry_date && !expiry) {
      errors.push(`${label}: expiry date is not a valid date.`);
    } else if (expiry && expiryAlreadyPassed(expiry, todayIsoDate())) {
      errors.push(`${label}: expiry date has already passed.`);
    }
  });

  if (!anyReceiving) {
    errors.push("Enter a quantity to receive on at least one line.");
  }

  return { ok: errors.length === 0, errors };
}

// ─── Suppliers ──────────────────────────────────────────────────────────────

export interface SupplierInputLike {
  supplier_name?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  city?: string | null;
  area?: string | null;
  notes?: string | null;
  credit_limit?: string | number | null;
  credit_days?: string | number | null;
  credit_policy?: string | null;
  preferred_payment_method?: string | null;
  allow_over_limit?: boolean | null;
  allow_overdue_sales?: boolean | null;
}

export function validateSupplierInput(input: SupplierInputLike): ValidationResult {
  const errors: string[] = [];

  const name = normalizeOptionalText(input.supplier_name);
  if (!name) {
    errors.push("Supplier name is required.");
  } else if (name.length > MAX_SUPPLIER_NAME_LENGTH) {
    errors.push(`Supplier name must be ${MAX_SUPPLIER_NAME_LENGTH} characters or fewer.`);
  }

  const optionalFields: Array<[keyof SupplierInputLike, string]> = [
    ["contact_person", "Contact person"],
    ["phone", "Phone"],
    ["whatsapp", "WhatsApp"],
    ["city", "City"],
    ["area", "Area"],
  ];
  optionalFields.forEach(([field, label]) => {
    const value = normalizeOptionalText(input[field]);
    if (value && value.length > MAX_TEXT_FIELD_LENGTH) {
      errors.push(`${label} must be ${MAX_TEXT_FIELD_LENGTH} characters or fewer.`);
    }
  });

  const notes = normalizeOptionalText(input.notes);
  if (notes && notes.length > MAX_NOTES_LENGTH) {
    errors.push(`Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`);
  }

  const creditLimit = normalizeOptionalNumber(input.credit_limit);
  if (creditLimit !== null && creditLimit < 0) {
    errors.push("Credit limit cannot be negative.");
  }

  const creditDays = normalizeOptionalNumber(input.credit_days);
  if (creditDays !== null && creditDays < 0) {
    errors.push("Credit days cannot be negative.");
  }

  const creditPolicy = normalizeOptionalText(input.credit_policy);
  if (creditPolicy && !["cash_only", "unrestricted"].includes(creditPolicy)) {
    errors.push("Credit policy must be 'cash_only' or 'unrestricted'.");
  }

  return { ok: errors.length === 0, errors };
}

// ─── Purchase transactions ──────────────────────────────────────────────────

export interface PurchaseTransactionLineLike {
  product_id?: string | number | null;
  quantity?: string | number | null;
  purchase_price?: string | number | null;
  selling_price?: string | number | null;
  batch_number?: string | null;
  expiry_date?: string | null;
  unit_mode?: string | null;
}

export interface PurchaseTransactionInputLike {
  supplier_id: string | null | undefined;
  purchase_date?: string | null;
  payment_type?: string | null;
  supplier_invoice_number?: string | null;
  notes?: string | null;
  lines: PurchaseTransactionLineLike[];
}

export function validatePurchaseTransactionInput(input: PurchaseTransactionInputLike): ValidationResult {
  const errors: string[] = [];

  if (!input.supplier_id) {
    errors.push("A supplier is required.");
  }

  const paymentType = normalizeOptionalText(input.payment_type);
  if (paymentType && !["cash", "credit"].includes(paymentType.toLowerCase())) {
    errors.push("Payment type must be 'cash' or 'credit'.");
  }

  const purchaseDate = normalizeOptionalDate(input.purchase_date);
  if (input.purchase_date && !purchaseDate) {
    errors.push("Purchase date is not a valid date.");
  }

  const notes = normalizeOptionalText(input.notes);
  if (notes && notes.length > MAX_NOTES_LENGTH) {
    errors.push(`Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`);
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    errors.push("Add at least one product line.");
  } else {
    input.lines.forEach((line, index) => {
      const label = `Line ${index + 1}`;
      if (!line.product_id) {
        errors.push(`${label}: select a product.`);
      }
      const quantity = normalizeOptionalNumber(line.quantity);
      if (quantity === null || quantity <= 0) {
        errors.push(`${label}: quantity must be greater than zero.`);
      }
      const purchasePrice = normalizeOptionalNumber(line.purchase_price);
      if (purchasePrice === null || purchasePrice <= 0) {
        errors.push(`${label}: purchase price must be greater than zero.`);
      }
      const sellingPrice = normalizeOptionalNumber(line.selling_price);
      if (sellingPrice !== null && sellingPrice < 0) {
        errors.push(`${label}: selling price cannot be negative.`);
      }
      const batch = normalizeOptionalText(line.batch_number);
      if (batch && batch.length > MAX_BATCH_NUMBER_LENGTH) {
        errors.push(`${label}: batch number is too long.`);
      }
      // Reference date is the purchase date — the date the goods were
      // received — or today when no purchase date is given.
      const expiry = normalizeOptionalDate(line.expiry_date);
      if (line.expiry_date && !expiry) {
        errors.push(`${label}: expiry date is not a valid date.`);
      } else if (expiry && expiryAlreadyPassed(expiry, purchaseDate ?? todayIsoDate())) {
        errors.push(`${label}: expiry date has already passed.`);
      }
      if (line.unit_mode && !["main", "subunit"].includes(line.unit_mode)) {
        errors.push(`${label}: unit mode must be main or subunit.`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

export interface PurchaseReturnLineLike {
  product_id?: string | number | null;
  quantity?: string | number | null;
  unit_price?: string | number | null;
  batch_number?: string | null;
  expiry_date?: string | null;
}

export interface PurchaseReturnInputLike {
  supplier_id: string | null | undefined;
  return_date?: string | null;
  reason?: string | null;
  lines: PurchaseReturnLineLike[];
}

export function validatePurchaseReturnInput(input: PurchaseReturnInputLike): ValidationResult {
  const errors: string[] = [];

  if (!input.supplier_id) {
    errors.push("A supplier is required.");
  }

  const reason = normalizeOptionalText(input.reason);
  if (reason && reason.length > MAX_REASON_LENGTH) {
    errors.push(`Reason must be ${MAX_REASON_LENGTH} characters or fewer.`);
  }

  const returnDate = normalizeOptionalDate(input.return_date);
  if (input.return_date && !returnDate) {
    errors.push("Return date is not a valid date.");
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    errors.push("Add at least one product line.");
  } else {
    input.lines.forEach((line, index) => {
      const label = `Line ${index + 1}`;
      if (!line.product_id) {
        errors.push(`${label}: select a product.`);
      }
      const quantity = normalizeOptionalNumber(line.quantity);
      if (quantity === null || quantity <= 0) {
        errors.push(`${label}: quantity must be greater than zero.`);
      }
      const unitPrice = normalizeOptionalNumber(line.unit_price);
      if (unitPrice !== null && unitPrice < 0) {
        errors.push(`${label}: unit price cannot be negative.`);
      }
      const batch = normalizeOptionalText(line.batch_number);
      if (batch && batch.length > MAX_BATCH_NUMBER_LENGTH) {
        errors.push(`${label}: batch number is too long.`);
      }
      // Reference date is the return date — or today when no return date is
      // given. A returned batch that was already expired on that date must
      // not be written back into stock as good stock.
      const expiry = normalizeOptionalDate(line.expiry_date);
      if (line.expiry_date && !expiry) {
        errors.push(`${label}: expiry date is not a valid date.`);
      } else if (expiry && expiryAlreadyPassed(expiry, returnDate ?? todayIsoDate())) {
        errors.push(`${label}: expiry date has already passed.`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}
