// Landed-cost allocation: purchase-invoice expenses (transport, fuel,
// loading) spread across lines by line value (quantity fallback when the
// invoice value is zero). Supplier total is never changed by this.
export type LandedLine = { quantity: number; purchase_price: number };
export type LandedAllocation = {
  allocatedExpense: number;
  landedUnitCost: number;
  basis: "value" | "quantity";
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function allocateLandedCost(lines: LandedLine[], expenseTotal: number): LandedAllocation[] {
  const total = Math.max(0, Number(expenseTotal) || 0);
  const values = lines.map((l) => Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.purchase_price) || 0));
  const valueSum = values.reduce((a, b) => a + b, 0);
  const quantities = lines.map((l) => Math.max(0, Number(l.quantity) || 0));
  const qtySum = quantities.reduce((a, b) => a + b, 0);
  const basis: "value" | "quantity" = valueSum > 0 ? "value" : "quantity";
  const weights = basis === "value" ? values : quantities;
  const weightSum = basis === "value" ? valueSum : qtySum;
  const shares = lines.map((_, i) => (weightSum > 0 ? round3((total * weights[i]) / weightSum) : 0));
  // Rounding remainder goes to the largest line so shares foot exactly.
  const remainder = round3(total - shares.reduce((a, b) => a + b, 0));
  if (remainder !== 0 && shares.length > 0) {
    const largest = weights.indexOf(Math.max(...weights));
    shares[largest] = round3(shares[largest] + remainder);
  }
  return lines.map((line, i) => ({
    allocatedExpense: shares[i],
    landedUnitCost: Math.round(((Number(line.purchase_price) || 0) +
      (Number(line.quantity) > 0 ? shares[i] / Number(line.quantity) : 0)) * 10000) / 10000,
    basis,
  }));
}

// Landed payee accounting: who the money belongs to decides the
// ledger. Supplier-billed adds supplier payable; transporter-paid
// leaves the supplier ledger untouched and posts cash/account
// outflow; employee-paid is a reimbursement payable; transporter
// invoiced separately is a named payable. All are capitalised into
// landed cost, never operating expense, never purchase_price.
export type LandedPayeeType =
  | "supplier_billed" | "transporter_paid" | "employee_paid" | "transporter_invoiced";
export interface LandedPayeePosting {
  payeeType: LandedPayeeType;
  supplierId: string | null; // set only when supplier-billed
  paymentAccountId: string | null; // transporter-paid from account
  payeeProfileId: string | null; // employee reimbursement
  reimbursementStatus: "pending" | null;
  capitalised: true;
}
export function resolveLandedPayee(input: {
  payeeType?: string | null; supplierId: string;
  paymentAccountId?: string | null; actorProfileId?: string | null;
}): LandedPayeePosting {
  const type = (["supplier_billed", "transporter_paid", "employee_paid", "transporter_invoiced"]
    .includes(input.payeeType ?? "") ? input.payeeType : "transporter_paid") as LandedPayeeType;
  return {
    payeeType: type,
    supplierId: type === "supplier_billed" ? input.supplierId : null,
    paymentAccountId: type === "transporter_paid" ? (input.paymentAccountId ?? null) : null,
    payeeProfileId: type === "employee_paid" ? (input.actorProfileId ?? null) : null,
    reimbursementStatus: type === "employee_paid" ? "pending" : null,
    capitalised: true,
  };
}
