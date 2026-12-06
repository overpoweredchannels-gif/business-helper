import "./validation-environment";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createOrder,
  updateOrder,
  setOrderStatus,
  OrderError,
  type OrderHeaderInput,
  type OrderCtx,
} from "../src/lib/sales/orders-service";

// Sales Orders Slice A commit 1 — orders-service tests (Claude confirmed
// patch, 6 Dec 2026). The service is tested against a chainable fake
// Supabase client (repo style: test-staff-login-generic-error.ts); nothing
// here touches tradeos-test or any live database.

const CTX: OrderCtx = { organizationId: "org-1", actorProfileId: "profile-owner" };

const CUSTOMER_ID = "cust-1";
const PRODUCT_A = "prod-a";
const PRODUCT_B = "prod-b";

function validInput(overrides: Partial<OrderHeaderInput> = {}): OrderHeaderInput {
  return {
    customerId: CUSTOMER_ID,
    orderDate: "2026-12-06",
    expectedDate: "2026-12-08",
    notes: "test order",
    items: [
      { product_id: PRODUCT_A, quantity: 2, selling_price: 100, discount: 0, unit_mode: "main" },
      { product_id: PRODUCT_B, quantity: 1, selling_price: 50 },
    ],
    ...overrides,
  };
}

type QueryResult = { data: unknown; error: { code?: string; message: string } | null };
type Respond = (table: string, q: FakeQueryState) => QueryResult;

type FakeQueryState = {
  op: "select" | "insert" | "update" | "delete";
  payload?: unknown;
  filters: Record<string, unknown>;
  columns?: string;
};

type CallRecord = { table: string; op: string; payload?: unknown; filters: Record<string, unknown> };

function createFakeDb(respond: Respond, rpcNumbers: number[] = [101, 102, 103]) {
  const calls: CallRecord[] = [];
  let rpcIndex = 0;

  class FakeQuery {
    private state: FakeQueryState = { op: "select", filters: {} };
    constructor(private table: string) {}
    select(columns?: string) {
      this.state.columns = columns;
      return this;
    }
    insert(payload: unknown) {
      this.state.op = "insert";
      this.state.payload = payload;
      return this;
    }
    update(payload: unknown) {
      this.state.op = "update";
      this.state.payload = payload;
      return this;
    }
    delete() {
      this.state.op = "delete";
      return this;
    }
    eq(col: string, val: unknown) {
      this.state.filters[col] = val;
      return this;
    }
    in(col: string, vals: unknown) {
      this.state.filters[col] = vals;
      return this;
    }
    async maybeSingle(): Promise<QueryResult> {
      return this.execute();
    }
    async single(): Promise<QueryResult> {
      return this.execute();
    }
    then(onFulfilled: (v: QueryResult) => unknown, onRejected: (e: unknown) => unknown) {
      return this.execute().then(onFulfilled, onRejected);
    }
    private async execute(): Promise<QueryResult> {
      calls.push({ table: this.table, op: this.state.op, payload: this.state.payload, filters: { ...this.state.filters } });
      return respond(this.table, this.state);
    }
  }

  const fake = {
    calls,
    from(table: string) {
      return new FakeQuery(table) as never;
    },
    async rpc(name: string, params: Record<string, unknown>): Promise<QueryResult> {
      calls.push({ table: `rpc:${name}`, op: "rpc", payload: params, filters: {} });
      assert.equal(name, "next_invoice_number", "number generation uses the next_invoice_number RPC");
      const n = rpcNumbers[rpcIndex] ?? rpcNumbers[rpcNumbers.length - 1];
      rpcIndex += 1;
      return { data: n, error: null };
    },
  };
  return fake as unknown as SupabaseClient & { calls: CallRecord[] };
}

// Default happy-path responder: customer + products belong to org-1,
// header insert succeeds, items insert succeeds.
function happyRespond(headerId = "order-1"): Respond {
  return (table, q) => {
    if (table === "customers") return { data: { id: CUSTOMER_ID }, error: null };
    if (table === "products") {
      const ids = (q.filters.id as string[]) ?? [];
      return { data: ids.map((id) => ({ id })), error: null };
    }
    if (table === "sales_orders") {
      if (q.op === "insert") return { data: { id: headerId, so_number: "SO-000101" }, error: null };
      if (q.op === "select") return { data: { id: "order-1", status: "draft" }, error: null };
      return { data: null, error: null };
    }
    if (table === "sales_order_items") {
      if (q.op === "select") return { data: [], error: null };
      return { data: null, error: null };
    }
    return { data: null, error: null };
  };
}

async function assertOrderError(
  promise: Promise<unknown>,
  code: string,
  status: number,
  label: string,
): Promise<void> {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof OrderError, `${label}: throws OrderError`);
    assert.equal((e as OrderError).code, code, `${label}: code is ${code}`);
    assert.equal((e as OrderError).status, status, `${label}: status is ${status}`);
    return;
  }
  assert.fail(`${label}: expected OrderError ${code}, but it did not throw`);
}

async function main(): Promise<void> {
  // --- createOrder validation. ---
  await assertOrderError(createOrder(createFakeDb(happyRespond()), CTX, validInput({ customerId: "" })), "customer_required", 400, "createOrder rejects missing customerId");
  await assertOrderError(createOrder(createFakeDb(happyRespond()), CTX, validInput({ items: [] })), "items_required", 400, "createOrder rejects empty items");
  await assertOrderError(
    createOrder(createFakeDb(happyRespond()), CTX, validInput({ items: [{ product_id: PRODUCT_A, quantity: 0 }] })),
    "quantity_invalid",
    400,
    "createOrder rejects quantity <= 0",
  );
  await assertOrderError(
    createOrder(createFakeDb(happyRespond()), CTX, validInput({ items: [{ product_id: PRODUCT_A, quantity: 1, selling_price: "abc" as never }] })),
    "amount_invalid",
    400,
    "createOrder rejects non-numeric price",
  );

  // --- createOrder 404 when the customer belongs to another org. ---
  await assertOrderError(
    createOrder(
      createFakeDb((table, q) => (table === "customers" ? { data: null, error: null } : happyRespond()(table, q))),
      CTX,
      validInput(),
    ),
    "customer_not_found",
    404,
    "createOrder 404 when the customer belongs to another org",
  );

  // --- createOrder 404 when a product belongs to another org. ---
  await assertOrderError(
    createOrder(
      createFakeDb((table, q) =>
        table === "products" ? { data: [{ id: PRODUCT_A }], error: null } : happyRespond()(table, q),
      ),
      CTX,
      validInput(),
    ),
    "product_not_found",
    404,
    "createOrder 404 when a product belongs to another org",
  );

  // --- createOrder writes the exact owner insert columns. ---
  const dbCols = createFakeDb(happyRespond());
  const created = await createOrder(dbCols, CTX, validInput());
  assert.equal(created.id, "order-1", "createOrder returns the created order id");
  const headerInsert = dbCols.calls.find((c) => c.table === "sales_orders" && c.op === "insert");
  assert.ok(headerInsert, "createOrder inserts the header");
  assert.deepEqual(
    headerInsert?.payload,
    {
      organization_id: "org-1",
      so_number: "SO-000101",
      customer_id: CUSTOMER_ID,
      order_date: "2026-12-06",
      expected_date: "2026-12-08",
      notes: "test order",
      status: "draft",
      created_by_profile_id: "profile-owner",
    },
    "createOrder writes the exact owner insert columns",
  );
  const itemsInsert = dbCols.calls.find((c) => c.table === "sales_order_items" && c.op === "insert");
  assert.ok(itemsInsert, "createOrder inserts the items");
  assert.deepEqual(
    (itemsInsert?.payload as Array<Record<string, unknown>>).map((r) => ({
      product_id: r.product_id,
      quantity_ordered: r.quantity_ordered,
      quantity_delivered: r.quantity_delivered,
      unit_price: r.unit_price,
      discount: r.discount,
      unit_mode: r.unit_mode,
    })),
    [
      { product_id: PRODUCT_A, quantity_ordered: 2, quantity_delivered: 0, unit_price: 100, discount: 0, unit_mode: "main" },
      { product_id: PRODUCT_B, quantity_ordered: 1, quantity_delivered: 0, unit_price: 50, discount: 0, unit_mode: "main" },
    ],
    "createOrder writes the exact item rows",
  );

  // --- createOrder retries on 23505 and succeeds with a regenerated so_number. ---
  let headerAttempts = 0;
  const dbRetry = createFakeDb((table, q) => {
    if (table === "sales_orders" && q.op === "insert") {
      headerAttempts += 1;
      if (headerAttempts === 1) return { data: null, error: { code: "23505", message: "duplicate key" } };
      return { data: { id: "order-2", so_number: "SO-000102" }, error: null };
    }
    return happyRespond()(table, q);
  });
  const retried = await createOrder(dbRetry, CTX, validInput());
  assert.equal(retried.so_number, "SO-000102", "createOrder retries on 23505 with a regenerated so_number");
  const soNumbers = dbRetry.calls
    .filter((c) => c.table === "sales_orders" && c.op === "insert")
    .map((c) => (c.payload as { so_number: string }).so_number);
  assert.deepEqual(soNumbers, ["SO-000101", "SO-000102"], "each 23505 retry regenerates the number");

  // --- createOrder gives up after 3 collisions (409 so_number_conflict). ---
  await assertOrderError(
    createOrder(
      createFakeDb((table, q) =>
        table === "sales_orders" && q.op === "insert"
          ? { data: null, error: { code: "23505", message: "duplicate key" } }
          : happyRespond()(table, q),
      ),
      CTX,
      validInput(),
    ),
    "so_number_conflict",
    409,
    "createOrder gives up after 3 collisions",
  );

  // --- createOrder deletes the header if the items insert fails. ---
  const dbItemsFail = createFakeDb((table, q) => {
    if (table === "sales_order_items" && q.op === "insert")
      return { data: null, error: { code: "23503", message: "fk violation" } };
    return happyRespond()(table, q);
  });
  await assertOrderError(createOrder(dbItemsFail, CTX, validInput()), "23503", 500, "createOrder fails when the items insert fails");
  const headerDelete = dbItemsFail.calls.find((c) => c.table === "sales_orders" && c.op === "delete");
  assert.ok(headerDelete, "createOrder deletes the just-created header on items failure");
  assert.deepEqual(headerDelete?.filters, { id: "order-1", organization_id: "org-1" }, "header delete is scoped to our own row only");

  // --- updateOrder 409 on a non-draft order. ---
  await assertOrderError(
    updateOrder(
      createFakeDb((table, q) =>
        table === "sales_orders" && q.op === "select" ? { data: { id: "order-1", status: "delivered" }, error: null } : happyRespond()(table, q),
      ),
      CTX,
      "order-1",
      validInput(),
    ),
    "order_not_editable",
    409,
    "updateOrder 409 on a non-draft order",
  );

  // --- updateOrder 404 for an unknown / other-org order id. ---
  await assertOrderError(
    updateOrder(
      createFakeDb((table, q) => (table === "sales_orders" && q.op === "select" ? { data: null, error: null } : happyRespond()(table, q))),
      CTX,
      "order-9",
      validInput(),
    ),
    "order_not_found",
    404,
    "updateOrder 404 for another org's order id",
  );

  // --- updateOrder restores old items if the re-insert fails. ---
  const oldItems = [
    { id: "item-old-1", sales_order_id: "order-1", product_id: PRODUCT_A, quantity_ordered: 2, quantity_delivered: 0, unit_price: 100, discount: 0, unit_mode: "main" },
    { id: "item-old-2", sales_order_id: "order-1", product_id: PRODUCT_B, quantity_ordered: 1, quantity_delivered: 0, unit_price: 50, discount: 0, unit_mode: "main" },
  ];
  const dbRestore = createFakeDb((table, q) => {
    if (table === "sales_order_items" && q.op === "select") return { data: oldItems, error: null };
    if (table === "sales_order_items" && q.op === "insert") {
      // First insert is the re-insert (new rows, no id); the restore insert carries the old ids.
      const rows = q.payload as Array<Record<string, unknown>>;
      if (rows[0] && typeof rows[0].id === "string") return { data: null, error: null };
      return { data: null, error: { code: "23503", message: "fk violation" } };
    }
    return happyRespond()(table, q);
  });
  await assertOrderError(updateOrder(dbRestore, CTX, "order-1", validInput()), "23503", 500, "updateOrder fails when the re-insert fails");
  const itemInserts = dbRestore.calls.filter((c) => c.table === "sales_order_items" && c.op === "insert");
  assert.equal(itemInserts.length, 2, "updateOrder attempts the restore insert after the re-insert fails");
  assert.deepEqual(itemInserts[1]?.payload, oldItems, "updateOrder restores the snapshot of old items");

  // --- setOrderStatus accepts confirmed, delivered, cancelled from draft. ---
  for (const target of ["confirmed", "delivered", "cancelled"] as const) {
    const dbStatus = createFakeDb(happyRespond());
    const r = await setOrderStatus(dbStatus, CTX, "order-1", target);
    assert.deepEqual(r, { id: "order-1", from: "draft", to: target }, `setOrderStatus accepts draft -> ${target}`);
    const statusUpdate = dbStatus.calls.find((c) => c.table === "sales_orders" && c.op === "update");
    assert.equal((statusUpdate?.payload as { status: string }).status, target, `setOrderStatus writes status ${target}`);
  }

  // --- setOrderStatus 409 for locked targets. ---
  for (const target of ["pending_approval", "approved", "rejected", "converted"]) {
    await assertOrderError(
      setOrderStatus(createFakeDb(happyRespond()), CTX, "order-1", target),
      "use_conversion_flow",
      409,
      `setOrderStatus 409 for target ${target}`,
    );
  }

  // --- setOrderStatus 409 for an order currently in a locked state. ---
  for (const current of ["pending_approval", "converted"]) {
    await assertOrderError(
      setOrderStatus(
        createFakeDb((table, q) =>
          table === "sales_orders" && q.op === "select" ? { data: { id: "order-1", status: current }, error: null } : happyRespond()(table, q),
        ),
        CTX,
        "order-1",
        "delivered",
      ),
      "status_locked",
      409,
      `setOrderStatus 409 for an order currently ${current}`,
    );
  }

  // --- setOrderStatus 409 for an order currently delivered or cancelled (terminal). ---
  for (const current of ["delivered", "cancelled"]) {
    await assertOrderError(
      setOrderStatus(
        createFakeDb((table, q) =>
          table === "sales_orders" && q.op === "select" ? { data: { id: "order-1", status: current }, error: null } : happyRespond()(table, q),
        ),
        CTX,
        "order-1",
        "cancelled",
      ),
      "status_locked",
      409,
      `setOrderStatus 409 for an order currently ${current} (terminal)`,
    );
  }

  // --- setOrderStatus 404 for another org's order id. ---
  await assertOrderError(
    setOrderStatus(
      createFakeDb((table, q) => (table === "sales_orders" && q.op === "select" ? { data: null, error: null } : happyRespond()(table, q))),
      CTX,
      "order-9",
      "delivered",
    ),
    "order_not_found",
    404,
    "setOrderStatus 404 for another org's order id",
  );

  console.log("Orders service tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
