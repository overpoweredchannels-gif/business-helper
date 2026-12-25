import { DEFAULT_DIAL_CODE, DIAL_CODES } from "@/lib/regional/dial-codes";

/** Split a stored phone value into its dial code and national part.
 * - Empty value: the form default code, so a new number starts international.
 * - `+<code>...`: the longest matching dial code wins (so +1242 beats +1).
 * - Anything else (local numbers such as 0300...): no code selected, the
 *   value is kept exactly as stored until the user picks a code. */
function splitPhone(value: string): { code: string; national: string } {
  if (!value) return { code: DEFAULT_DIAL_CODE, national: "" };
  if (value.startsWith("+")) {
    const digits = value.slice(1);
    let best = "";
    for (const entry of DIAL_CODES) {
      if (digits.startsWith(entry.code) && entry.code.length > best.length) best = entry.code;
    }
    if (best) return { code: best, national: digits.slice(best.length) };
    return { code: "", national: value };
  }
  // Local trunk form (0300...): show the default country code instead of
  // the bare "Code" placeholder; the stored value is untouched until edit,
  // when joinPhone writes the international form.
  if (/^0\d/.test(value)) return { code: DEFAULT_DIAL_CODE, national: value.slice(1) };
  return { code: "", national: value };
}

/** Join a code and a national part back into one stored value.
 * - No national part: empty (a bare code is never stored).
 * - No code: the national part unchanged (local numbers stay local).
 * - With a code: `+<code><national>` with one leading trunk `0` dropped,
 *   the standard international form (0300... + 92 = +92300...). */
function joinPhone(code: string, national: string): string {
  if (!national) return "";
  if (!code) return national;
  return `+${code}${national.replace(/^0/, "")}`;
}

/** A phone/WhatsApp field with a country-code picker in front of it.
 * The stored value stays one string (the same `phone`/`whatsapp` field the
 * save path already sends), so nothing downstream changes. The picker sits
 * in the Enter chain: Enter on the code select moves to the number, Enter
 * on the number moves to the next field, exactly like the other fields. */
export function PhoneWithCode({
  label,
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Compact settings variant: short "+92" code chip and a proportionate
   * number field instead of a full-width country-name select. */
  compact?: boolean;
  disabled?: boolean;
}) {
  const { code, national } = splitPhone(value);
  return (
    <label className="flex min-w-0 flex-col gap-2 text-sm text-foreground/80">
      <span className={compact ? "font-medium text-foreground" : undefined}>{label}</span>
      <span className="flex min-w-0 gap-2">
        <select
          aria-label={`${label} country code`}
          value={code}
          disabled={disabled}
          onChange={(e) => onChange(joinPhone(e.target.value, national))}
          className={
            compact
              ? "min-h-11 w-[5.75rem] shrink-0 rounded-lg border border-input bg-background px-2 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              : "rounded border border-input px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          }
        >
          <option value="">Code</option>
          {DIAL_CODES.map((entry) => (
            <option key={`${entry.code}-${entry.country}`} value={entry.code}>
              {compact ? `+${entry.code}` : `${entry.country} (+${entry.code})`}
            </option>
          ))}
        </select>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={national}
          disabled={disabled}
          onChange={(e) => onChange(joinPhone(code, e.target.value))}
          className={
            compact
              ? "min-h-11 w-full min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              : "w-full min-h-11 rounded border border-input px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          }
        />
      </span>
    </label>
  );
}
