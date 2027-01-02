import { createSupabaseService } from "@/lib/supabase/server";
import { formatAiMoney } from "./ai-money";
import { buildCustomerLedger } from "./customer-ledger";
import type { MemoryWriterRawData } from "../brain/contracts/memory";

export type FactSale = { customer_id?: string | null; customer_name?: string | null; sale_date?: string | null; created_at?: string | null; total_amount?: number | string | null; status?: string | null };
type Period = "today" | "month" | "all";
export type FactIntent = { todaySales: boolean; topCustomer: boolean; creditList: boolean; period: Period; romanUrdu: boolean };

const norm = (s: string) => s.toLowerCase().replace(/[?.,!]/g, " ").replace(/\s+/g, " ").trim();
export function detectFactIntent(message: string): FactIntent | null {
  const raw = message || "";
  const t = norm(raw);
  const romanUrdu = /[\u0600-\u06ff]/.test(raw) || /\b(ajj|aaj|daso|batao|btao|kitni|kitna|mera|meri|sab se|sab ton|gahak|grahak|bikri|hoyi|hui|hai|ne|da|di)\b/.test(t);
  const today = /\b(today|ajj|aaj)\b/.test(t) || /آج/.test(raw);
  const month = /\b(this month|current month|is mahine|is month|mahine di|month di)\b/.test(t);
  const salesWord = /\b(sales|sale|bikri|revenue)\b/.test(t);
  const topCustomer = (/\b(top|best|biggest|highest|largest|sab se zyada|sab ton zyada|sab se wadda|sab ton wadda)\b/.test(t) && /\b(customer|customers|gahak|grahak|client)\b/.test(t))
    || /\btop customer\b/.test(t);
  const todaySales = today && salesWord;
  const creditWord = /\b(credit|udhaar|udhar|outstanding|receivables?|baki|baqi|bakaya|lena|lene)\b/.test(t) || /(ادھار|باقی|بقایا)/.test(raw);
  const creditAsk = /\b(kis|kinna|kitna|kitni|kina|who|which|list|each|har|all|sab|customers?|gahak|grahak|baki|baqi|outstanding|receivables?)\b/.test(t) || /(کس|کتنا|باقی)/.test(raw);
  const creditList = creditWord && creditAsk && !/\b(limit|policy|days)\b/.test(t);
  if (!todaySales && !topCustomer && !creditList) return null;
  return { todaySales, topCustomer, creditList, period: today ? "today" : month ? "month" : "all", romanUrdu };
}

export function dateInTimezone(now: Date, timeZone: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
  catch { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
}
const day = (s: FactSale) => String(s.sale_date ?? s.created_at ?? "").slice(0, 10);
const amount = (s: FactSale) => { const n = Number(s.total_amount); return Number.isFinite(n) ? n : 0; };
const valid = (s: FactSale) => !["cancelled", "voided", "draft"].includes(String(s.status ?? "").toLowerCase());

export function buildFactAnswer(intent: FactIntent, sales: FactSale[], names: Map<string, string>, today: string, currency: unknown): string {
  const rows = sales.filter(valid);
  const inPeriod = (s: FactSale) => intent.period === "all" ? true : intent.period === "today" ? day(s) === today : day(s).slice(0, 7) === today.slice(0, 7);
  const parts: string[] = [];
  if (intent.todaySales) {
    const todays = rows.filter((s) => day(s) === today);
    const total = todays.reduce((sum, s) => sum + amount(s), 0);
    parts.push(intent.romanUrdu
      ? `Ajj (${today}) di sales ${formatAiMoney(total, currency)} hai, ${todays.length} invoice${todays.length === 1 ? "" : "s"} naal.`
      : `Today's sales (${today}) are ${formatAiMoney(total, currency)} from ${todays.length} invoice${todays.length === 1 ? "" : "s"}.`);
  }
  if (intent.topCustomer) {
    const by = new Map<string, { name: string; total: number; invoices: number }>();
    for (const s of rows.filter(inPeriod)) {
      const name = s.customer_name?.trim() || (s.customer_id ? names.get(s.customer_id) : undefined) || "Walk-in";
      const row = by.get(name) ?? { name, total: 0, invoices: 0 };
      row.total += amount(s); row.invoices += 1; by.set(name, row);
    }
    const top = [...by.values()].sort((a, b) => b.total - a.total || b.invoices - a.invoices || a.name.localeCompare(b.name))[0];
    const periodLabel = intent.period === "today" ? (intent.romanUrdu ? "ajj da" : "today's") : intent.period === "month" ? (intent.romanUrdu ? "is mahine da" : "this month's") : (intent.romanUrdu ? "all-time" : "all-time");
    if (!top) parts.push(intent.romanUrdu ? `${periodLabel} top customer halle koi nahi, kyunke is period vich koi sale record nahi.` : `There is no ${periodLabel} top customer yet because there are no sales in this period.`);
    else parts.push(intent.romanUrdu
      ? `${periodLabel} top customer ${top.name} hai: ${formatAiMoney(top.total, currency)} di sales, ${top.invoices} invoice${top.invoices === 1 ? "" : "s"}.`
      : `${periodLabel[0].toUpperCase() + periodLabel.slice(1)} top customer is ${top.name}: ${formatAiMoney(top.total, currency)} in sales from ${top.invoices} invoice${top.invoices === 1 ? "" : "s"}.`);
  }
  return parts.join(" ");
}

export type CreditRow = { name: string; outstanding: number; overdue?: number };
export function buildCreditAnswer(rows: CreditRow[], romanUrdu: boolean, currency: unknown): string {
  const owing = rows.filter((r) => r.outstanding > 0.005).sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
  const total = owing.reduce((sum, r) => sum + r.outstanding, 0);
  if (!owing.length) return romanUrdu ? "Kisi customer da credit baki nahi hai. Total outstanding " + formatAiMoney(0, currency) + " hai." : "No customer has credit outstanding. Total outstanding is " + formatAiMoney(0, currency) + ".";
  const lines = owing.map((r, i) => `${i + 1}. ${r.name} — ${formatAiMoney(r.outstanding, currency)}${r.overdue && r.overdue > 0.005 ? (romanUrdu ? ` (overdue ${formatAiMoney(r.overdue, currency)})` : ` (overdue ${formatAiMoney(r.overdue, currency)})`) : ""}`);
  const head = romanUrdu
    ? `Credit baki walay ${owing.length} customer${owing.length === 1 ? "" : "s"} ne, total ${formatAiMoney(total, currency)}:`
    : `${owing.length} customer${owing.length === 1 ? "" : "s"} have credit outstanding, totalling ${formatAiMoney(total, currency)}:`;
  return [head, ...lines].join("\n");
}

async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = []; const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await query(from, from + size - 1);
    if (error || !data) throw new Error("Exact records could not be loaded");
    rows.push(...data); if (data.length < size) return rows;
  }
}

export async function deterministicFactReply(message: string, organizationId: string, fallbackCurrency: unknown, createClient = createSupabaseService): Promise<string | null> {
  const intent = detectFactIntent(message);
  if (!intent) return null;
  const client = createClient();
  const org = await client.from("organizations").select("books_currency, regional_preferences").eq("id", organizationId).maybeSingle();
  const timeZone = org.data?.regional_preferences?.timeZone || "Asia/Karachi";
  const currency = org.data?.books_currency ?? org.data?.regional_preferences?.accountingCurrency ?? fallbackCurrency;
  const [sales, customers] = await Promise.all([
    allRows<any>((from, to) => client.from("sales_transactions").select("id, customer_id, invoice_number, sale_date, created_at, total_amount, discount_amount, tax_rate, payment_type, credit_due_date, status").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
    allRows<any>((from, to) => client.from("customers").select("id, customer_name, credit_limit, credit_days, allow_over_limit, allow_overdue_sales, created_at").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
  ]);
  const parts: string[] = [];
  if (intent.todaySales || intent.topCustomer) parts.push(buildFactAnswer(intent, sales, new Map(customers.map((c: any) => [c.id, c.customer_name || "Walk-in"])), dateInTimezone(new Date(), timeZone), currency));
  if (intent.creditList) {
    const [salesItems, customerPayments, customerPaymentAllocations, salesReturns, salesReturnItems] = await Promise.all([
      allRows<any>((from, to) => client.from("sales_items").select("id, sales_transaction_id, product_id, quantity, selling_price, discount").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
      allRows<any>((from, to) => client.from("customer_payments").select("id, customer_id, amount, payment_date, voided_at, created_at").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
      allRows<any>((from, to) => client.from("customer_payment_allocations").select("id, customer_payment_id, sales_transaction_id, amount").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
      allRows<any>((from, to) => client.from("sales_returns").select("id, sales_transaction_id, status").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
      allRows<any>((from, to) => client.from("sales_return_items").select("id, sales_return_id, quantity, unit_price, discount").eq("organization_id", organizationId).order("id", { ascending: true }).range(from, to)),
    ]);
    const raw = {
      organizationId, organizationName: "", ownerName: "", timezone: timeZone, currency: String(currency ?? "PKR"),
      products: [], customers, suppliers: [], salesTransactions: sales.filter(valid), salesItems,
      purchaseTransactions: [], purchaseItems: [], expenses: [], staff: [], tasks: [], alerts: [],
      customerPayments, customerPaymentAllocations, salesReturns, salesReturnItems,
    } as unknown as MemoryWriterRawData;
    const ledger = buildCustomerLedger(raw);
    parts.push(buildCreditAnswer(ledger.customers.map((c) => ({ name: c.customerName || "Walk-in", outstanding: c.outstandingBalance, overdue: c.overdueAmount })), intent.romanUrdu, currency));
  }
  return parts.join("\n\n");
}
