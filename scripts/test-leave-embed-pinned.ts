import "./validation-environment";
import { readFileSync } from "node:fs";

const src = readFileSync("src/app/api/leave/route.ts", "utf8");
const unpinned = src.match(/employee:employees\(/g);
if (unpinned) {
  console.error(`FAIL: ${unpinned.length} unpinned employees embed(s) in /api/leave`);
  process.exit(1);
}
console.log("PASS: /api/leave embeds are pinned");
