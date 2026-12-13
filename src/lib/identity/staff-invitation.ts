// TradeOS FSM — Staff self-onboarding.
//
// Employees sign in with a Profile ID (login_id) + Password. They never need an
// email. Internally TradeOS uses Supabase Auth with a generated hidden email
// address (never shown/entered by the employee). The employee is linked to the
// owner's organization and all access is governed by the owner's permissions.
//
// Language note: this module has no React hook, so the WhatsApp template
// reads its lines straight from the message tables via the caller's
// `language` instead of t(). The caller (EmployeeManagement) passes its
// current language, so the invite arrives in the owner's UI language.

import { messages } from "@/lib/regional/messages";
import type { Language } from "@/lib/regional/settings";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Deterministic-ish Profile ID from a name, made unique per organization. */
export function buildBaseLoginId(fullName: string): string {
  const cleaned = fullName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleaned.length === 0) return "STAFF";
  const letters = cleaned.replace(/[^A-Z]/g, "");
  const initials = letters.length >= 2 ? letters.slice(0, 2) : (letters + "T").slice(0, 2);
  const digits = String(cleaned.length).padStart(2, "0");
  return `${initials}${digits}`;
}

/** Ensures a Profile ID is unique against existing login_ids for the org. */
export async function makeUniqueLoginId(
  baseBase: string,
  isTaken: (loginId: string) => Promise<boolean>,
): Promise<string> {
  const base = baseBase.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "STAF";
  let candidate = base;
  let attempts = 0;
  while (attempts < 50 && (await isTaken(candidate))) {
    attempts++;
    candidate = `${base}${attempts}`;
  }
  return candidate;
}

/** A 130-bit bearer token. Only its digest is stored on the employee. */
export function generateInviteCode(): string {
  const randomValues = new Uint8Array(26);
  crypto.getRandomValues(randomValues);
  let code = "";
  for (const value of randomValues) {
    code += CODE_CHARS[value % CODE_CHARS.length];
  }
  return code;
}

/** Hidden Supabase email for an employee — never surfaced to the user. */
export function buildHiddenEmail(loginId: string, organizationId: string): string {
  const safe = loginId.toLowerCase().replace(/[^a-z0-9]/g, "");
  const orgPart = organizationId.slice(0, 10).replace(/-/g, "");
  return `${safe}_${orgPart}@staff.tradeos.internal`;
}

export function buildInviteLink(origin: string, inviteCode: string, organizationId: string): string {
  const url = new URL("/invite", origin);
  url.searchParams.set("code", inviteCode);
  url.searchParams.set("org", organizationId);
  return url.href;
}

export function isInviteOrganizationId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "");
  const international = digits.startsWith("00") ? digits.slice(2)
    : /^03\d{9}$/.test(digits) ? `92${digits.slice(1)}` : digits;
  if (!/^[1-9]\d{7,14}$/.test(international)) return null;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppInviteMessage(input: {
  organizationName: string;
  employeeName: string;
  designationLabel?: string | null;
  loginId: string;
  inviteLink: string;
  language: Language;
}): string {
  const m = messages[input.language];
  const lines = [
    m['fsm.invite.welcome'].replace('{org}', input.organizationName),
    "",
    m['fsm.invite.hello'].replace('{name}', input.employeeName),
    input.designationLabel ? m['fsm.invite.addedAs'].replace('{designation}', input.designationLabel) : "",
    "",
    m['fsm.invite.profileId'].replace('{id}', input.loginId),
    "",
    m['fsm.invite.activate'],
    "",
    input.inviteLink,
    "",
    m['fsm.invite.loginUsing'],
    m['fsm.invite.profileId'].replace('{id}', input.loginId),
    m['fsm.invite.password'],
    "",
    m['fsm.invite.noEmail'],
  ];
  return lines.filter((line) => line !== null).join("\n");
}

export interface InviteConfig {
  origin: string;
  organizationName: string;
  designationLabels: Record<string, string>;
}

export function designationLabel(designation: string, labels: Record<string, string>): string {
  return labels[designation] ?? designation.replace(/_/g, " ");
}

export function validateStaffPassword(password: string): string | null {
  if (!password) return "Password is required.";
  if (password.length < 8) return "Password must be at least 8 characters long.";
  if (password.length > 72) return "Password must be 72 characters or fewer.";
  if (!/[A-Za-z]/.test(password)) return "Password must contain at least one letter.";
  if (!/\d/.test(password)) return "Password must contain at least one number.";
  return null;
}
