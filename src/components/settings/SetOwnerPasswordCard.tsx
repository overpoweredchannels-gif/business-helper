"use client";
import { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useRegional } from "@/components/regional/RegionalProvider";

/** Google-created owner: set a password on the SAME auth user/email, so
 * email+password sign-in reaches the same account and organization.
 * supabase.auth.updateUser adds the password credential to the signed-in
 * user — it never creates a second account. */
export function SetOwnerPasswordCard() {
  const { t } = useRegional();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null); setErr(null);
    if (password !== confirm) { setErr(t('auth.invite.passwordsMismatch')); return; }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) { setErr(t('auth.reset.passwordRule')); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setPassword(""); setConfirm("");
    setMsg(t('settings.setPasswordDone'));
  }
  const input = "min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <form onSubmit={submit} className="bs-section-card space-y-4">
      <h4 className="bs-card-title"><KeyRound aria-hidden="true" />{t('settings.setPassword')}</h4>
      <p className="text-sm text-muted-foreground">{t('settings.setPasswordHint')} {email && <strong className="text-foreground">{email}</strong>}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-2 text-sm"><span className="font-medium">{t('auth.reset.passwordPlaceholder')}</span>
          <input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required className={input} /></label>
        <label className="flex min-w-0 flex-col gap-2 text-sm"><span className="font-medium">{t('auth.reset.confirmPassword')}</span>
          <input type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} required className={input} /></label>
      </div>
      {err && <p role="alert" className="text-sm font-medium text-destructive">{err}</p>}
      {msg && <p role="status" className="text-sm font-medium text-success">{msg}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
        {busy && <Loader2 className="size-4 animate-spin" />}{t('settings.setPassword')}
      </button>
    </form>
  );
}
