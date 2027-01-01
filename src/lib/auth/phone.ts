/**
 * Mobile-number normalization for sign-in (mobile + password, no OTP).
 *
 * Canonical form is E.164 ("+923001234567"). Pakistani numbers are the
 * common case in Aankh shops, so the local forms owners actually type are
 * accepted and folded to +92:
 *   0300-1234567 / 0300 1234567 / 3001234567 / 923001234567 /
 *   00923001234567 / +92 300 1234567  ->  +923001234567
 * Other countries must be entered in international form (+<country><number>).
 *
 * This mirrors the SQL normalization in
 * src/lib/migrations/20270101_mobile_signin_phone.sql — keep the two in step.
 */

const PK_MOBILE_RE = /^\+923\d{9}$/;
const E164_RE = /^\+[1-9]\d{7,14}$/;

/** Normalize a typed mobile number to E.164, or null when it is not one. */
export function normalizeMobileNumber(input: string): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  // Only digits, one leading +, and the separators people type.
  if (!/^\+?[\d\s\-()]+$/.test(trimmed)) return null;

  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  if (!hasPlus && digits.startsWith("00")) {
    // International call prefix: 0092... -> +92...
    digits = digits.slice(2);
    return validateE164(`+${digits}`);
  }
  if (hasPlus) return validateE164(`+${digits}`);

  // Bare digits: fold the Pakistani local forms to +92.
  if (/^03\d{9}$/.test(digits)) return `+92${digits.slice(1)}`;
  if (/^3\d{9}$/.test(digits)) return `+92${digits}`;
  if (/^923\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

function validateE164(candidate: string): string | null {
  if (!E164_RE.test(candidate)) return null;
  // A +92 number that is not a mobile (landline etc.) can never be a
  // sign-in mobile; reject it here so the form can say so plainly.
  if (candidate.startsWith("+92") && !PK_MOBILE_RE.test(candidate)) return null;
  return candidate;
}

/** True when the sign-in identifier should be treated as a mobile number. */
export function looksLikeMobileNumber(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes("@")) return false;
  return normalizeMobileNumber(trimmed) !== null;
}

/**
 * Stored forms a legacy profiles.phone value may still be in (before the
 * phone_normalized backfill / for rows written by older code). The mobile
 * login lookup matches phone_normalized first and falls back to these raw
 * forms, so an employee whose phone was saved as "0300-1234567" can still
 * sign in. Every value here is digits/+ only, safe to embed in a PostgREST
 * or() filter.
 */
export function legacyPhoneForms(normalized: string): string[] {
  const forms = new Set<string>([normalized, normalized.slice(1)]);
  if (PK_MOBILE_RE.test(normalized)) {
    const national = normalized.slice(3); // 3001234567
    forms.add(`0${national}`);
    forms.add(national);
    forms.add(`0092${national}`);
  }
  return [...forms];
}
