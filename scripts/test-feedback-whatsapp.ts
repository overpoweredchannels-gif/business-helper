import "./validation-environment";
import assert from "node:assert/strict";
import {
  FEEDBACK_KINDS, FEEDBACK_LANGS, FEEDBACK_KINDS_WITH_PRODUCT, FEEDBACK_TEMPLATES,
  applyCountryCode, buildFeedbackWhatsAppLink, feedbackCustomerLabel,
  renderFeedbackMessage, resolveFeedbackRecipient,
} from "../src/lib/share/feedback-whatsapp";

// 1. Every kind x language renders with and without a product: no leftover
//    {placeholder}, no empty-looking gaps.
for (const kind of FEEDBACK_KINDS) for (const language of FEEDBACK_LANGS) for (const product of [undefined, "", "  ", "Safa Oil 1L"]) {
  const m = renderFeedbackMessage({ kind, language, shop: "OP TRADERS", customer: "Ali Store", product });
  assert.ok(!/\{\w+\}/.test(m), `leftover placeholder: ${kind}/${language}/${product}`);
  assert.ok(m.includes("OP TRADERS") && m.includes("Ali Store"), `shop/customer missing: ${kind}/${language}`);
  assert.ok(!/\s{2,}/.test(m) && !/\s[.?!،,]/.test(m), `bad spacing: ${kind}/${language}/${product}: ${m}`);
}

// 2. Product appears only for kinds that take one; salesman/general have no product variant.
for (const kind of FEEDBACK_KINDS) for (const language of FEEDBACK_LANGS) {
  const has = Boolean(FEEDBACK_TEMPLATES[kind][language].withProduct);
  assert.equal(has, FEEDBACK_KINDS_WITH_PRODUCT.includes(kind), `withProduct mismatch ${kind}/${language}`);
  const m = renderFeedbackMessage({ kind, language, shop: "S", customer: "C", product: "ZZ-PROD" });
  assert.equal(m.includes("ZZ-PROD"), has, `product shown wrongly ${kind}/${language}`);
}

// 3. Missing customer name drops cleanly (Latin and Urdu comma).
assert.match(renderFeedbackMessage({ kind: "general", language: "en", shop: "S" }), /^Assalam o Alaikum, this is/);
assert.match(renderFeedbackMessage({ kind: "general", language: "ur", shop: "S" }), /^السلام علیکم، یہ S/);

// 4. Typed product text cannot inject placeholders (single-pass fill).
const inj = renderFeedbackMessage({ kind: "product_quality", language: "en", shop: "S", customer: "C", product: "{shop}{customer}" });
assert.ok(inj.includes("{shop}{customer}"));

// 5. Label: business name first, contact person fallback.
assert.equal(feedbackCustomerLabel({ customer_name: " Ali Store ", contact_person: "Ali" }), "Ali Store");
assert.equal(feedbackCustomerLabel({ customer_name: "  ", contact_person: "Ali" }), "Ali");
assert.equal(feedbackCustomerLabel({ customer_name: null, contact_person: null }), "");

// 6. Recipient resolution.
assert.deepEqual(resolveFeedbackRecipient("+923001234567", null), { status: "ready", digits: "923001234567" });
assert.deepEqual(resolveFeedbackRecipient(null, "00923001234567"), { status: "ready", digits: "923001234567" });
assert.deepEqual(resolveFeedbackRecipient("03001234567", null),
  { status: "needs_country", field: "whatsapp", raw: "03001234567", suggestedDialCode: "92" });
assert.deepEqual(resolveFeedbackRecipient("", "0300-123 4567"),
  { status: "needs_country", field: "phone", raw: "0300-123 4567", suggestedDialCode: "92" });
// A ready phone beats a local whatsapp (no prompt needed).
assert.deepEqual(resolveFeedbackRecipient("03001234567", "+923009876543"), { status: "ready", digits: "923009876543" });
// Other 0-prefixed shapes: ask, but never pre-select Pakistan.
assert.deepEqual(resolveFeedbackRecipient("0212345678", null),
  { status: "needs_country", field: "whatsapp", raw: "0212345678", suggestedDialCode: null });
for (const bad of [null, undefined, "", "   ", "abc", "123", "3001234567"]) {
  assert.deepEqual(resolveFeedbackRecipient(bad, bad), { status: "missing" }, `expected missing for ${String(bad)}`);
}

// 7. Confirm-and-save value matches the PhoneWithCode form (+92300..., trunk 0 dropped).
assert.equal(applyCountryCode("03001234567", "92"), "+923001234567");
assert.equal(applyCountryCode("0300 123-4567", "92"), "+923001234567");
assert.equal(applyCountryCode("03001234567", "999"), null);
assert.equal(applyCountryCode("+923001234567", "92"), null);
assert.equal(applyCountryCode("123", "92"), null);
// Saved value is linkable straight away.
assert.deepEqual(resolveFeedbackRecipient(applyCountryCode("03001234567", "92"), null), { status: "ready", digits: "923001234567" });

// 8. Link encoding: Urdu, &, ?, newline survive a round trip.
const msg = "A&B? سلام\nline2";
const url = buildFeedbackWhatsAppLink("923001234567", msg);
assert.ok(url.startsWith("https://wa.me/923001234567?text="));
assert.equal(decodeURIComponent(url.split("?text=")[1]), msg);

// 9. A customer name is never rewritten: "Ali , Co" keeps its space-comma.
assert.ok(renderFeedbackMessage({ kind: "general", language: "en", shop: "S", customer: "Ali , Co" }).includes("Ali , Co"));

// 10. Wording pinning: every approved template names the customer and the
//     shop exactly once; product only in the withProduct variant, once.
const count = (s: string, ph: string) => s.split(ph).length - 1;
for (const kind of FEEDBACK_KINDS) for (const language of FEEDBACK_LANGS) {
  const tpl = FEEDBACK_TEMPLATES[kind][language];
  assert.equal(count(tpl.base, "{customer}"), 1, `base {customer} count ${kind}/${language}`);
  assert.equal(count(tpl.base, "{shop}"), 1, `base {shop} count ${kind}/${language}`);
  assert.equal(count(tpl.base, "{product}"), 0, `base {product} count ${kind}/${language}`);
  if (tpl.withProduct) {
    assert.equal(count(tpl.withProduct, "{customer}"), 1, `withProduct {customer} count ${kind}/${language}`);
    assert.equal(count(tpl.withProduct, "{shop}"), 1, `withProduct {shop} count ${kind}/${language}`);
    assert.equal(count(tpl.withProduct, "{product}"), 1, `withProduct {product} count ${kind}/${language}`);
  }
}

console.log("PASS: feedback WhatsApp templates, recipient resolution, country-code confirm");
