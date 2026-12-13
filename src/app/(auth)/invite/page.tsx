"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Lock, User, Hash, Briefcase, Building2, Loader2,
  CheckCircle2, AlertCircle, ArrowLeft, Eye, EyeOff,
} from "lucide-react";
import { validateStaffPassword } from "@/lib/identity/staff-invitation";
import { callCloudEndpoint } from "@/lib/desktop/cloud-endpoint";
import { readJsonBody } from "@/lib/tradeos/safe-json";
import { useRegional } from "@/components/regional/RegionalProvider";

interface InviteInfo {
  employeeId: string;
  fullName: string;
  loginId: string;
  designation: string | null;
  organizationName: string;
  status: string;
}

export default function InvitePage() {
  const { t } = useRegional();
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-panel p-4">
      <div className="text-sm text-body">{t('auth.invite.loading')}</div>
    </div>}>
      <InviteContent />
    </Suspense>
  );
}

function InviteContent() {
  const { t } = useRegional();
  const router = useRouter();
  const searchParams = useSearchParams();
  const codeFromUrl = searchParams.get("code") ?? "";
  const invitationOrg = searchParams.get("org") ?? undefined;

  const [code, setCode] = useState(codeFromUrl.toUpperCase());
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadInvite = useCallback(async (inviteCode: string) => {
    if (!inviteCode.trim()) {
      setInfo(null);
      setLoadError(null);
      return;
    }
    setLoadingInfo(true);
    setLoadError(null);
    try {
      const query = new URLSearchParams({ code: inviteCode });
      if (invitationOrg) query.set("org", invitationOrg);
      const res = await callCloudEndpoint(`/api/identity/staff/invite-info?${query}`, { cache: "no-store" });
      const data = await readJsonBody(res);
      if (res.ok && data?.ok && data.info) {
        setInfo(data.info);
      } else {
        setInfo(null);
        setLoadError(data?.error || t('auth.invite.notFound'));
      }
    } catch {
      setInfo(null);
      setLoadError(t('auth.invite.serverUnreachable'));
    } finally {
      setLoadingInfo(false);
    }
  }, [t, invitationOrg]);

  useEffect(() => {
    if (codeFromUrl) loadInvite(codeFromUrl.toUpperCase());
  }, [codeFromUrl, loadInvite]);

  const lockedField = (label: string, value: string, Icon: typeof User) => (
    <div className="grid gap-1.5">
      <label className="text-sm font-medium text-foreground">{label}</label>
      <div className="relative">
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
          <Icon className="size-4" />
        </div>
        <input
          className="flex h-11 w-full cursor-not-allowed rounded-lg border border-input bg-muted/40 px-3.5 py-2.5 pl-10 text-sm text-foreground/70 opacity-80"
          value={value}
          readOnly
          tabIndex={-1}
          aria-readonly
        />
        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
          Locked
        </span>
      </div>
    </div>
  );

  const passwordInputClass =
    "flex h-11 w-full rounded-lg border bg-card px-3.5 py-2.5 pl-10 pr-12 text-sm text-foreground transition-all placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError(t('auth.invite.codeRequired'));
      return;
    }
    const passwordError = validateStaffPassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError(t('auth.invite.passwordsMismatch'));
      return;
    }
    setLoading(true);
    try {
      const res = await callCloudEndpoint("/api/identity/staff/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), password, organizationId: invitationOrg }),
      });
      const data = await readJsonBody(res);
      if (!res.ok || !data?.ok) {
        setError(data?.error || t('auth.invite.acceptFailed'));
        return;
      }
      setSuccess(
        t('auth.invite.activated').replace('{name}', info?.fullName ?? ""),
      );
    } catch {
      setError(t('auth.invite.genericError'));
    } finally {
      setLoading(false);
    }
  };

  const showPasswordField = Boolean(info);

  return (
    <div className="aankh-auth-card">
      <div className="text-center mb-6">
        <h1 className="font-bold text-2xl text-foreground">{t('auth.invite.title')}</h1>
        <p className="text-sm text-body mt-1.5">
          Set your password to start using Aankh. You do not need an email address.
        </p>
      </div>

      {success ? (
        <div className="flex flex-col items-center gap-3 py-6">
          <CheckCircle2 className="size-12 text-success" />
          <p className="text-sm text-success text-center">{success}</p>
          {info?.loginId && <p className="text-sm font-medium">{t('auth.profileId')} <bdi>{info.loginId}</bdi></p>}
          <button type="button" onClick={() => router.push("/login")} className="min-h-11 rounded-lg bg-primary px-4 text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('auth.signInToTradeOs')}</button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-1.5">
            <label className="text-sm font-medium text-foreground">{t('auth.invite.codeLabel')}</label>
            <div className="relative">
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                <Lock className="size-4" />
              </div>
              <input
                className="flex h-11 w-full rounded-lg border border-input bg-card px-3.5 py-2.5 pl-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder={t('auth.invite.codePlaceholder')}
                value={code}
                disabled={loadingInfo || loading}
                onChange={(e) => { setCode(e.target.value.toUpperCase()); setInfo(null); setLoadError(null); setError(null); }}
                required
              />
            </div>
          </div>

          {code.trim() && !info && (
            <button
              type="button"
              disabled={loadingInfo}
              onClick={() => loadInvite(code)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-input bg-muted text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {loadingInfo ? <Loader2 className="size-4 animate-spin" /> : null}
              {loadingInfo ? t('auth.invite.checking') : t('auth.invite.checkInvitation')}
            </button>
          )}

          {loadError && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive-bg p-3 text-sm text-destructive">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          {info && (
            <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                {t('auth.invite.detailsProvided').replace('{org}', info.organizationName || t('auth.invite.managerFallback'))}
              </p>
              {lockedField(t('auth.invite.employeeName'), info.fullName, User)}
              {lockedField(t('auth.profileId'), info.loginId, Hash)}
              <div className="grid grid-cols-2 gap-3">
                {lockedField(t('auth.invite.organization'), info.organizationName, Building2)}
                {lockedField(
                  t('auth.invite.designation'),
                  info.designation ? info.designation.replace(/_/g, " ") : t('auth.invite.designationFallback'),
                  Briefcase,
                )}
              </div>
            </div>
          )}

          {showPasswordField && (
            <>
              <div className="grid gap-1.5">
                <label htmlFor="invite-password" className="text-sm font-medium text-foreground">{t('auth.invite.createPassword')}</label>
                <div className="relative" data-auth-private>
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                    <Lock className="size-4" />
                  </div>
                  <input
                    id="invite-password"
                    className={passwordInputClass}
                    type={showPassword ? "text" : "password"}
                    placeholder={t('auth.invite.passwordHint')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute inset-y-0 end-0 grid min-h-11 min-w-11 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <div className="grid gap-1.5">
                <label htmlFor="invite-confirm-password" className="text-sm font-medium text-foreground">{t('auth.invite.confirmPassword')}</label>
                <div className="relative" data-auth-private>
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
                    <Lock className="size-4" />
                  </div>
                  <input
                    id="invite-confirm-password"
                    className={passwordInputClass}
                    type={showConfirm ? "text" : "password"}
                    placeholder={t('auth.invite.confirmPlaceholder')}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((s) => !s)}
                    className="absolute inset-y-0 end-0 grid min-h-11 min-w-11 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={showConfirm ? t('auth.hidePassword') : t('auth.showPassword')}
                  >
                    {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive-bg p-3 text-sm text-destructive">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {showPasswordField && <button
            type="submit"
            disabled={loading || loadingInfo}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary text-primary-foreground font-medium shadow-sm transition-all hover:shadow-md disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : null}
            {loading ? t('auth.invite.activating') : t('auth.invite.activate')}
          </button>}

          <button
            type="button"
            onClick={() => router.push("/login")}
            className="flex items-center justify-center gap-1.5 text-sm text-body hover:text-foreground transition-colors mx-auto"
          >
            <ArrowLeft className="size-4" />
            Back to sign in
          </button>
        </form>
      )}
    </div>
  );
}
