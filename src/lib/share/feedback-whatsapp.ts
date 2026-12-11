import { DIAL_CODES } from "@/lib/regional/dial-codes";
import { buildWhatsAppLink, fillWhatsAppTemplate, parseWhatsAppNumber } from "@/lib/share/whatsapp";

/**
 * Owner-side "ask the customer for feedback" messages sent through WhatsApp.
 * Nothing is stored and nothing is sent by the app: the owner taps the
 * wa.me link and sends from his own WhatsApp.
 *
 * Message language is its own choice per message. It is deliberately NOT
 * the app `Language` type: Roman Urdu is not an app language, and adding
 * one would force a new entry for every key in regional/messages.ts.
 */
export type FeedbackKind = "product_quality" | "delivery" | "salesman" | "general";
export type FeedbackLang = "en" | "ur" | "ur_roman";

export const FEEDBACK_KINDS: readonly FeedbackKind[] = ["product_quality", "delivery", "salesman", "general"];
export const FEEDBACK_LANGS: readonly FeedbackLang[] = ["en", "ur", "ur_roman"];

/** Kinds that can name a product. Salesman and general never do. */
export const FEEDBACK_KINDS_WITH_PRODUCT: readonly FeedbackKind[] = ["product_quality", "delivery"];

type Template = { base: string; withProduct?: string };

// Wording approved by Umair, 11 Dec 2026. Placeholders: {customer} {shop} {product}.
export const FEEDBACK_TEMPLATES: Record<FeedbackKind, Record<FeedbackLang, Template>> = {
  product_quality: {
    en: {
      base: "Assalam o Alaikum {customer}, this is a message from {shop}. How is the quality of the products you bought from us? Please share your honest feedback, it helps us serve you better. Thank you!",
      withProduct: "Assalam o Alaikum {customer}, this is a message from {shop}. How is the quality of {product} you bought from us? Please share your honest feedback, it helps us serve you better. Thank you!",
    },
    ur: {
      base: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ آپ نے ہم سے جو مال خریدا، اس کا معیار کیسا ہے؟ براہِ مہربانی اپنی رائے بتائیں، اس سے ہمیں آپ کی بہتر خدمت کرنے میں مدد ملے گی۔ شکریہ!",
      withProduct: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ آپ نے ہم سے جو {product} خریدا، اس کا معیار کیسا ہے؟ براہِ مہربانی اپنی رائے بتائیں، اس سے ہمیں آپ کی بہتر خدمت کرنے میں مدد ملے گی۔ شکریہ!",
    },
    ur_roman: {
      base: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Aap ne hum se jo maal khareeda, uska maiyar kaisa hai? Barah-e-meherbani apni raye batayein, isse hamein aap ki behtar khidmat karne mein madad milegi. Shukriya!",
      withProduct: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Aap ne hum se jo {product} khareeda, uska maiyar kaisa hai? Barah-e-meherbani apni raye batayein, isse hamein aap ki behtar khidmat karne mein madad milegi. Shukriya!",
    },
  },
  delivery: {
    en: {
      base: "Assalam o Alaikum {customer}, this is a message from {shop}. Did your recent order reach you on time and in good condition? Please tell us about the delivery. Thank you!",
      withProduct: "Assalam o Alaikum {customer}, this is a message from {shop}. Did your recent order of {product} reach you on time and in good condition? Please tell us about the delivery. Thank you!",
    },
    ur: {
      base: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ کیا آپ کا حالیہ آرڈر وقت پر اور اچھی حالت میں پہنچ گیا؟ براہِ مہربانی ڈیلیوری کے بارے میں اپنی رائے بتائیں۔ شکریہ!",
      withProduct: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ کیا آپ کا حالیہ آرڈر ({product}) وقت پر اور اچھی حالت میں پہنچ گیا؟ براہِ مہربانی ڈیلیوری کے بارے میں اپنی رائے بتائیں۔ شکریہ!",
    },
    ur_roman: {
      base: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Kya aap ka haliya order waqt par aur achhi haalat mein pohanch gaya? Barah-e-meherbani delivery ke baare mein apni raye batayein. Shukriya!",
      withProduct: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Kya aap ka haliya order ({product}) waqt par aur achhi haalat mein pohanch gaya? Barah-e-meherbani delivery ke baare mein apni raye batayein. Shukriya!",
    },
  },
  salesman: {
    en: { base: "Assalam o Alaikum {customer}, this is a message from {shop}. How was your experience with our salesman who visited you? Was he polite and helpful? Please share your feedback. Thank you!" },
    ur: { base: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ ہمارا سیلزمین جو آپ سے ملنے آیا تھا، اس کا رویہ اور تعاون کیسا رہا؟ براہِ مہربانی اپنی رائے بتائیں۔ شکریہ!" },
    ur_roman: { base: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Hamara salesman jo aap se milne aaya tha, uska rawayya aur taawun kaisa raha? Barah-e-meherbani apni raye batayein. Shukriya!" },
  },
  general: {
    en: { base: "Assalam o Alaikum {customer}, this is a message from {shop}. Thank you for doing business with us. How was your overall experience? Please share any feedback or suggestion. Thank you!" },
    ur: { base: "السلام علیکم {customer}، یہ {shop} کی طرف سے پیغام ہے۔ ہمارے ساتھ کاروبار کرنے کا شکریہ۔ ہمارے ساتھ آپ کا مجموعی تجربہ کیسا رہا؟ کوئی رائے یا مشورہ ہو تو ضرور بتائیں۔ شکریہ!" },
    ur_roman: { base: "Assalam o Alaikum {customer}, yeh {shop} ki taraf se paigham hai. Hamare saath business karne ka shukriya. Hamare saath aap ka majmooi tajurba kaisa raha? Koi raye ya mashwara ho to zaroor batayein. Shukriya!" },
  },
};

/** Business name first, contact person as the fallback (Umair, 11 Dec 2026). */
export function feedbackCustomerLabel(c: { customer_name?: string | null; contact_person?: string | null }): string {
  return (c.customer_name ?? "").trim() || (c.contact_person ?? "").trim();
}

export function renderFeedbackMessage(input: {
  kind: FeedbackKind;
  language: FeedbackLang;
  shop: string;
  customer?: string | null;
  product?: string | null;
}): string {
  const tpl = FEEDBACK_TEMPLATES[input.kind][input.language];
  const product = (input.product ?? "").trim();
  const text = product && tpl.withProduct ? tpl.withProduct : tpl.base;
  const customer = (input.customer ?? "").trim();
  // No name: drop the placeholder and its leading space
  // ("Alaikum {customer}, this" -> "Alaikum, this").
  const template = customer ? text : text.replace(/\s\{customer\}/, "");
  return fillWhatsAppTemplate(template, {
    customer,
    shop: input.shop.trim(),
    product,
  });
}

export type FeedbackRecipient =
  | { status: "ready"; digits: string }
  | { status: "needs_country"; field: "whatsapp" | "phone"; raw: string; suggestedDialCode: string | null }
  | { status: "missing" };

/** A local number: digits only, with the trunk 0 and no country code. */
function isLocalNumber(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  return /^0\d{7,14}$/.test(cleaned);
}

/**
 * Pakistani mobile (03xx, 11 digits) is the only shape we suggest a code for.
 * Other 0-prefixed numbers exist in other countries, so for those the owner
 * must pick the code himself and nothing is pre-selected.
 */
export function suggestDialCode(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  return /^03\d{9}$/.test(cleaned) ? "92" : null;
}

/** WhatsApp field first, then phone. Local numbers ask for a country code once. */
export function resolveFeedbackRecipient(
  whatsapp: string | null | undefined,
  phone: string | null | undefined,
): FeedbackRecipient {
  const ready = parseWhatsAppNumber(whatsapp) ?? parseWhatsAppNumber(phone);
  if (ready) return { status: "ready", digits: ready };
  if (isLocalNumber(whatsapp)) {
    return { status: "needs_country", field: "whatsapp", raw: whatsapp.trim(), suggestedDialCode: suggestDialCode(whatsapp) };
  }
  if (isLocalNumber(phone)) {
    return { status: "needs_country", field: "phone", raw: phone.trim(), suggestedDialCode: suggestDialCode(phone) };
  }
  return { status: "missing" };
}

/**
 * The value saved on the customer record after the owner confirms the code:
 * the same `+<code><national>` string PhoneWithCode stores (one leading trunk
 * 0 dropped). Returns null for a code that is not in DIAL_CODES.
 * Keep in sync with joinPhone() in components/customers/PhoneWithCode.tsx.
 */
export function applyCountryCode(raw: string, dialCode: string): string | null {
  if (!DIAL_CODES.some((d) => d.code === dialCode)) return null;
  const national = raw.trim().replace(/[\s\-()]/g, "");
  if (!/^0\d{7,14}$/.test(national)) return null;
  const value = `+${dialCode}${national.replace(/^0/, "")}`;
  return parseWhatsAppNumber(value) ? value : null;
}

export function buildFeedbackWhatsAppLink(digits: string, message: string): string {
  return buildWhatsAppLink(digits, message);
}
