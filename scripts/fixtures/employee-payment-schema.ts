import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";

/** Apply the actual Business Settings payment migrations to synthetic tables. */
export async function installEmployeePaymentSchema(db: PGlite) {
  for (const file of [
    "20261223_payment_accounts.sql",
    "20261224_payment_posting_foundation.sql",
    "20261224_payment_account_rpcs.sql",
    "20261224_sale_purchase_collection_accounts.sql",
  ]) await db.exec(readFileSync(`src/lib/migrations/${file}`, "utf8"));
}
