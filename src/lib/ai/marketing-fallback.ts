export function isMarketingQuestion(message: string): boolean {
  const t = (message || "").toLowerCase();
  return /\b(marketing|market|promot\w*|advertis\w*|ads?|sale[s]? badha\w*|bikri badha\w*|customers? (lao|bulao|increase)|growth|whatsapp|facebook|instagram|offer|discount campaign)\b/.test(t)
    || /(مارکیٹنگ|اشتہار)/.test(message || "");
}

export function marketingFallbackReply(message: string): string {
  const romanUrdu = /[\u0600-\u06ff]/.test(message || "") || /\b(karo|karna|daso|batao|bikri|gahak|grahak|kiven|kaise|chahida)\b/i.test(message || "");
  if (romanUrdu) {
    return [
      "Marketing provider halle jawab nahi de reha, par eh practical plan hun hi shuru kar sakde ho:",
      "1. Sab ton zyada bikne walay 5 products di saaf photo + price WhatsApp status te shop board te lagao, roz ik product.",
      "2. Purane customers nu WhatsApp te sirf oh offer bhejo jo unhan di pichli khareed naal milda hove; har roz spam na karo.",
      "3. Slow stock te chhota bundle banao (fast product + slow product) taake stock vi nikle te bill vi wadhe.",
      "4. Credit walay customers nu pehle politely baki yaad karwao, phir navi offer do — collection te sale dono behtar hon ge.",
      "5. Har offer da result note karo: kinne customer aaye, kinni sale hoyi. Jo offer kam kare, ohi dobara chalao.",
      "Thodi der baad dobara puchho, main tuhade asal sales/stock records de hisaab naal specific marketing plan bana devangi.",
    ].join("\n");
  }
  return [
    "The marketing provider is not responding right now, but you can start this practical plan today:",
    "1. Post a clear photo and price of your 5 best-selling products on WhatsApp status and in the shop, one product a day.",
    "2. Message past customers only with offers matching what they bought before; do not spam daily.",
    "3. Bundle slow stock with a fast seller so stock clears and bill value rises.",
    "4. Politely remind credit customers of their balance first, then share the new offer.",
    "5. Note each offer's result — customers reached and sales made — and repeat only what worked.",
    "Ask again shortly and I will build a specific plan from your actual sales and stock records.",
  ].join("\n");
}
