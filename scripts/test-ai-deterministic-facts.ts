import assert from "node:assert/strict";
import { buildFactAnswer, detectFactIntent } from "../src/lib/ai/deterministic-facts";
const sales=[
 {customer_id:"1",sale_date:"2027-01-02",total_amount:100,status:"paid"},
 {customer_id:"2",sale_date:"2027-01-02",total_amount:300,status:"paid"},
 {customer_id:"1",sale_date:"2026-12-31",total_amount:1000,status:"paid"},
 {customer_id:"2",sale_date:"2027-01-02",total_amount:9999,status:"cancelled"},
];
const names=new Map([["1","Alpha"],["2","Beta"]]);
let intent=detectFactIntent("ajj di sales te top customer daso")!;
assert.equal(intent.romanUrdu,true); assert.equal(intent.period,"today");
let answer=buildFactAnswer(intent,sales,names,"2027-01-02","PKR");
assert.match(answer,/Ajj \(2027-01-02\) di sales/); assert.match(answer,/400/); assert.match(answer,/top customer Beta/); assert.match(answer,/300/);
intent=detectFactIntent("who is my top customer?")!;
answer=buildFactAnswer(intent,sales,names,"2027-01-02","PKR");
assert.match(answer,/All-time top customer is Alpha/); assert.match(answer,/1,100/);
assert.equal(detectFactIntent("marketing advice do"),null);
console.log("test-ai-deterministic-facts PASS");
