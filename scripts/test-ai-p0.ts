import assert from "node:assert";import fs from "node:fs";
const read=(p:string)=>fs.readFileSync(p,"utf8");
for(const p of ["src/app/api/business-brain/route.ts","src/app/api/ai-business-query/route.ts","src/app/api/ai/executive/route.ts","src/app/api/ai/sales/create/route.ts","src/app/api/ai/purchases/create/route.ts"]) assert.match(read(p),/requireAiOwner/,p);
assert.match(read("src/lib/ai/owner-guard.ts"),/AI_READ_ONLY/);assert.match(read("src/lib/ai/owner-guard.ts"),/AI_CONSOLIDATION_ENABLED/);
assert.match(read("src/hooks/useAIChat.ts"),/tradeos_ai_chat_v2/);assert.doesNotMatch(read("src/hooks/useAIChat.ts"),/tradeos_ai_chat_v1/);
assert.match(read("src/components/ai/AIAssistant.tsx"),/never auto-submitted/);assert.match(read("src/app/page.tsx"),/voice never auto-submits/);
assert.match(read("src/app/page.tsx"),/AI is read-only in this release/);
console.log("ai-p0 PASS");
