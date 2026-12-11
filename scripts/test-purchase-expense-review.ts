import "./validation-environment";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PATCH,
  applyPurchaseExpenseReview,
  canUpdateExpenseReview,
  validateExpenseReviewPatchBody,
} from "../src/app/api/purchases/[id]/route";
import type { ActorContext } from "../src/lib/identity/types";

// G3 Slice A, msg-68 fixes — PATCH /api/purchases/[id] tests.
// (1) expense_reviewed_at is set by the server (now()), never from the
//     client: the client sends the status only, and a body carrying
//     expense_reviewed_at is rejected as an unknown key.
// (2) Unknown body keys fail with 400 and leave the row unchanged.
// (3) A repeat of the current status returns 200 with no second audit
//     entry; audit entries carry old status, new status and actor.
// (4) expenses_added requires at least one non-deleted expense in the
//     same org linked to the purchase (expenses.purchase_transaction_id),
//     else 409. The other two statuses need no check. The link column
//     was verified in code/schema (both expense insert sites, the sync
//     engine, and the SQL precedent in production_phase10); expenses
//     have no soft-delete marker and no delete path in the app, so
//     presence is the check.
// The permission gate is tested at the gate-function level plus the
// anon 401 through the real handler. The live HTTP matrix (owner /
// purchases tick / expenses tick / neither 403 / other org 404 /
// anon 401 / ai_assistant holder 403) needs a deployed build — see the
// live-test list printed at the end of this file's report.

type Row = Record<string, unknown>;

// --- Minimal in-memory fake of the PostgREST chainable API, covering
// exactly the call shapes the route uses: select/eq/maybeSingle,
// update/eq/select/maybeSingle, select/eq/limit (awaited directly),
// insert (awaited directly, audit_logs). ---
class FakeQueryBuilder implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
  private readonly table: Row[];
  private mode: "select" | "update" | "insert" = "select";
  private readonly filters: Array<{ col: string; val: unknown }> = [];
  private patch: Row | null = null;
  private insertRow: Row | null = null;
  private limitCount: number | null = null;

  constructor(table: Row[]) {
    this.table = table;
  }

  // Columns are recorded only for parity with the real builder; the
  // fake returns full rows and the assertions check the fields.
  select(columns: string): this {
    void columns;
    return this;
  }

  eq(col: string, val: unknown): this {
    this.filters.push({ col, val });
    return this;
  }

  limit(n: number): this {
    this.limitCount = n;
    return this;
  }

  update(patch: Row): this {
    this.mode = "update";
    this.patch = patch;
    return this;
  }

  insert(row: Row): this {
    this.mode = "insert";
    this.insertRow = row;
    return this;
  }

  private matches(row: Row): boolean {
    return this.filters.every(({ col, val }) => row[col] === val);
  }

  private runSelect(): { data: Row[]; error: null } {
    let rows = this.table.filter((row) => this.matches(row));
    if (this.limitCount !== null) rows = rows.slice(0, this.limitCount);
    return { data: rows, error: null };
  }

  async maybeSingle(): Promise<{ data: unknown; error: null }> {
    if (this.mode === "update" && this.patch) {
      const matched = this.table.filter((row) => this.matches(row));
      for (const row of matched) Object.assign(row, this.patch);
      return { data: matched[0] ?? null, error: null };
    }
    const { data } = this.runSelect();
    return { data: data[0] ?? null, error: null };
  }

  then<TResult1 = { data: unknown; error: { message: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    let result: { data: unknown; error: { message: string } | null };
    if (this.mode === "insert" && this.insertRow) {
      this.table.push({ ...this.insertRow });
      result = { data: [this.insertRow], error: null };
    } else {
      result = this.runSelect();
    }
    return Promise.resolve(result).then(onfulfilled, onrejected);
  }
}

class FakeSupabaseClient {
  readonly tables: Record<string, Row[]>;

  constructor(tables: Record<string, Row[]>) {
    this.tables = tables;
  }

  from(table: string): FakeQueryBuilder {
    if (!this.tables[table]) this.tables[table] = [];
    return new FakeQueryBuilder(this.tables[table]);
  }
}

function actor(overrides: Partial<ActorContext> & { role: ActorContext["role"]; permissions?: ActorContext["permissions"] }): ActorContext {
  return {
    profileId: "actor-1",
    organizationId: "org-1",
    email: "owner@example.com",
    role: overrides.role,
    isOwner: overrides.role === "owner",
    isActive: true,
    permissions: overrides.permissions ?? [],
  };
}

const owner = actor({ role: "owner" });
const purchasesTick = actor({ role: "staff", permissions: ["purchases_create"] });
const expensesTick = actor({ role: "staff", permissions: ["expenses_manage"] });

function seedDb(): FakeSupabaseClient {
  return new FakeSupabaseClient({
    purchase_transactions: [
      { id: "p1", invoice_number: "P-1", expense_review_status: null, expense_reviewed_at: null, organization_id: "org-1" },
      { id: "p2", invoice_number: "P-2", expense_review_status: "review_later", expense_reviewed_at: null, organization_id: "org-1" },
      { id: "p3", invoice_number: "P-3", expense_review_status: "expenses_added", expense_reviewed_at: "2026-12-01T00:00:00.000Z", organization_id: "org-1" },
      { id: "p-other", invoice_number: "P-9", expense_review_status: null, expense_reviewed_at: null, organization_id: "org-2" },
    ],
    expenses: [
      { id: "e1", purchase_transaction_id: "p1", organization_id: "org-1" },
      { id: "e3", purchase_transaction_id: "p3", organization_id: "org-1" },
    ],
    audit_logs: [],
  });
}

function purchase(db: FakeSupabaseClient, id: string): Row {
  const row = db.tables.purchase_transactions.find((item) => item.id === id);
  assert.ok(row, `seed purchase ${id} exists`);
  return row;
}

async function main(): Promise<void> {
  // --- (1) Body validation: status only; unknown keys fail 400. ---
  const valid = validateExpenseReviewPatchBody({ expense_review_status: "expenses_added" });
  assert.equal(valid.ok, true, "status-only body validates");
  if (valid.ok) assert.equal(valid.status, "expenses_added", "validated status passes through");

  const withTotal = validateExpenseReviewPatchBody({ expense_review_status: "review_later", total_amount: 5 });
  assert.equal(withTotal.ok, false, "total_amount is an unknown key");
  if (!withTotal.ok) {
    assert.equal(withTotal.status, 400, "unknown key fails with 400");
    assert.match(withTotal.error, /total_amount/, "400 names the unknown key");
  }

  const withTimestamp = validateExpenseReviewPatchBody({
    expense_review_status: "expenses_added",
    expense_reviewed_at: "2020-01-01T00:00:00.000Z",
  });
  assert.equal(withTimestamp.ok, false, "a client-supplied expense_reviewed_at is an unknown key");
  if (!withTimestamp.ok) assert.equal(withTimestamp.status, 400, "client timestamp fails with 400");

  const badStatus = validateExpenseReviewPatchBody({ expense_review_status: "bogus" });
  assert.equal(badStatus.ok, false, "an invalid status fails");
  if (!badStatus.ok) assert.equal(badStatus.status, 400, "invalid status fails with 400");

  const missingStatus = validateExpenseReviewPatchBody({});
  assert.equal(missingStatus.ok, false, "a missing status fails");
  if (!missingStatus.ok) assert.equal(missingStatus.status, 400, "missing status fails with 400");

  const notAnObject = validateExpenseReviewPatchBody("expenses_added");
  assert.equal(notAnObject.ok, false, "a non-object body fails");
  if (!notAnObject.ok) assert.equal(notAnObject.status, 400, "non-object body fails with 400");

  // --- (2) Permission gate matrix (gate-function level; the live HTTP
  // matrix is listed at the end — it needs a deployed build). ---
  assert.equal(canUpdateExpenseReview(owner), true, "owner passes the gate");
  assert.equal(canUpdateExpenseReview(actor({ role: "admin" })), false, "retired admin role grants no access");
  assert.equal(canUpdateExpenseReview(purchasesTick), true, "purchases_create tick passes the gate");
  assert.equal(canUpdateExpenseReview(expensesTick), true, "expenses_manage tick passes the gate");
  assert.equal(
    canUpdateExpenseReview(actor({ role: "purchase_officer", permissions: ["purchases_create"] })),
    true,
    "purchase officer passes via built-in purchases_create",
  );
  assert.equal(canUpdateExpenseReview(actor({ role: "staff", permissions: [] })), false, "a user with neither tick fails the gate");
  assert.equal(
    canUpdateExpenseReview(actor({ role: "viewer", permissions: ["ai_assistant"] })),
    false,
    "an ai_assistant holder fails the gate (403 as intended)",
  );

  // --- (3) Anonymous request through the real handler → 401. ---
  const anon = await PATCH(
    new Request("http://localhost/api/purchases/p1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expense_review_status: "review_later" }),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: "p1" }) },
  );
  assert.equal(anon.status, 401, "no token gets 401 through the real handler");

  // --- (4) expenses_added with a linked expense → 200, server-set
  // timestamp, one audit entry with old/new status and actor. ---
  const db = seedDb();
  const fake = db as unknown as SupabaseClient;
  const before = Date.now();
  const flip = await applyPurchaseExpenseReview(fake, owner, "p1", { expense_review_status: "expenses_added" });
  assert.equal(flip.status, 200, "expenses_added with a linked expense succeeds");
  const p1 = purchase(db, "p1");
  assert.equal(p1.expense_review_status, "expenses_added", "row flips to expenses_added");
  assert.equal(typeof p1.expense_reviewed_at, "string", "the server sets expense_reviewed_at");
  const reviewedAt = Date.parse(String(p1.expense_reviewed_at));
  assert.ok(!Number.isNaN(reviewedAt), "reviewed_at is a valid timestamp");
  assert.ok(reviewedAt >= before - 1000 && reviewedAt <= Date.now() + 1000, "reviewed_at is now, not a client value");
  assert.notEqual(p1.expense_reviewed_at, "2020-01-01T00:00:00.000Z", "a forged client timestamp is never stored");
  assert.equal(db.tables.audit_logs.length, 1, "exactly one audit entry is written");
  const audit = db.tables.audit_logs[0] as Row;
  assert.equal((audit.old_values as Row).expense_review_status, null, "audit carries the old status");
  assert.equal((audit.new_values as Row).expense_review_status, "expenses_added", "audit carries the new status");
  assert.equal(audit.actor_profile_id, "actor-1", "audit carries the actor");
  assert.equal(audit.actor_email, "owner@example.com", "audit carries the actor email");

  // --- (5) Idempotent repeat → 200, unchanged, no second audit entry,
  // and the row's reviewed_at is untouched. ---
  const repeat = await applyPurchaseExpenseReview(fake, owner, "p1", { expense_review_status: "expenses_added" });
  assert.equal(repeat.status, 200, "a repeat of the current status still returns 200");
  assert.equal(repeat.payload.unchanged, true, "the repeat is flagged unchanged");
  assert.equal(db.tables.audit_logs.length, 1, "the repeat writes no second audit entry");
  assert.equal(purchase(db, "p1").expense_reviewed_at, p1.expense_reviewed_at, "the repeat does not rewrite reviewed_at");

  // --- (6) expenses_added with NO linked expense → 409, row unchanged,
  // no audit entry. ---
  const noLink = await applyPurchaseExpenseReview(fake, owner, "p2", { expense_review_status: "expenses_added" });
  assert.equal(noLink.status, 409, "expenses_added with no linked expense fails with 409");
  assert.equal(purchase(db, "p2").expense_review_status, "review_later", "the 409 leaves the row unchanged");
  assert.equal(db.tables.audit_logs.length, 1, "the 409 writes no audit entry");

  // --- (7) The other two statuses need no expense check. ---
  const later = await applyPurchaseExpenseReview(fake, owner, "p2", { expense_review_status: "review_later" });
  assert.equal(later.status, 200, "review_later succeeds with no linked expense");
  assert.equal(purchase(db, "p2").expense_reviewed_at, null, "review_later stores a null reviewed_at");
  const noExpense = await applyPurchaseExpenseReview(fake, owner, "p2", { expense_review_status: "no_additional_expense" });
  assert.equal(noExpense.status, 200, "no_additional_expense succeeds with no linked expense");
  assert.equal(typeof purchase(db, "p2").expense_reviewed_at, "string", "no_additional_expense sets reviewed_at server-side");

  // --- (8) Unknown key / invalid status through the core → 400, row
  // unchanged, no audit entry. ---
  const auditCount = db.tables.audit_logs.length;
  const badKey = await applyPurchaseExpenseReview(fake, owner, "p2", {
    expense_review_status: "review_later",
    supplier_id: "s1",
  });
  assert.equal(badKey.status, 400, "an unknown key fails with 400 in the core");
  const badStatusCore = await applyPurchaseExpenseReview(fake, owner, "p2", { expense_review_status: "bogus" });
  assert.equal(badStatusCore.status, 400, "an invalid status fails with 400 in the core");
  assert.equal(db.tables.audit_logs.length, auditCount, "the 400s write no audit entry");

  // --- (9) Another org's id → 404, not 403; no audit entry. ---
  const otherOrg = await applyPurchaseExpenseReview(fake, owner, "p-other", { expense_review_status: "review_later" });
  assert.equal(otherOrg.status, 404, "another org's purchase answers 404");
  assert.equal(db.tables.audit_logs.length, auditCount, "the 404 writes no audit entry");

  // --- (10) Source-level: the server sets reviewed_at; no client sends
  // it any more. ---
  const routeSource = readFileSync("src/app/api/purchases/[id]/route.ts", "utf8");
  assert.ok(
    routeSource.includes('const reviewedAt = requested === "review_later" ? null : new Date().toISOString();'),
    "the route sets reviewed_at server-side from now()",
  );
  assert.ok(!routeSource.includes('"expense_reviewed_at" in body'), "the route never reads reviewed_at from the client body");
  assert.ok(routeSource.includes("if (!linked || linked.length === 0)"), "the route checks for a linked expense");
  assert.ok(routeSource.includes('return { status: 409,'), "the link check fails with 409");

  const pageSource = readFileSync("src/app/page.tsx", "utf8");
  assert.ok(
    pageSource.includes("body: { expense_review_status: string },"),
    "the page helper sends the status only",
  );
  assert.ok(!pageSource.includes("expense_reviewed_at: now"), "no call site sends expense_reviewed_at: now");
  assert.ok(!pageSource.includes("expense_reviewed_at: new Date().toISOString()"), "no call site sends a client timestamp");
  assert.ok(!pageSource.includes("expense_reviewed_at: null"), "no call site sends a null reviewed_at");

  const syncSource = readFileSync("src/lib/offline/expense-sync.ts", "utf8");
  assert.ok(
    syncSource.includes('JSON.stringify({ expense_review_status: "expenses_added" })'),
    "the sync engine sends the status only",
  );
  assert.ok(!syncSource.includes("expense_reviewed_at: new Date().toISOString()"), "the sync engine sends no client timestamp");

  console.log(
    "Purchase expense-review tests passed: server-set reviewed_at, unknown keys 400, idempotent repeats with one audit entry, expenses_added link check 409, gate matrix, anon 401, other-org 404.",
  );
  console.log(
    "LIVE TESTS STILL OWED (need a deployed build — not covered here): owner 200; purchases-tick user 200; expenses_manage-only user 200 (proves the interim-gate regression is fixed — today the interim gate blocks their direct status update and the warning is silent); neither tick 403; other-org owner 404; anon 401; ai_assistant-holder viewer/warehouse 403; invalid status 400 with row unchanged; exactly one audit row per flip; desktop offline-then-reconnect flips to expenses_added after sync; revoked tick leaves 'needs review' with no retry loop.",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
