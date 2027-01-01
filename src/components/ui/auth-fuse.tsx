"use client";

import * as React from "react";
import { useState, useCallback, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Mail, Lock, User, Eye, EyeOff, Loader2, Phone,
  CheckCircle2, AlertCircle,
  ArrowLeft
} from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { supabase } from "@/lib/supabase/client";
import { authorizedFetch } from "@/lib/tradeos/authorized-fetch";
import { mobileLoginViaCloud, staffLoginViaCloud } from "@/lib/desktop/cloud-endpoint";
import { isDesktopApp } from "@/lib/offline/identity-cache";
import {
  DESKTOP_AUTH_CALLBACK_URL,
  DESKTOP_AUTH_RECOVERY_CALLBACK_URL,
  desktopAuthBridge,
} from "@/lib/offline/desktop-auth-callback";
import { useRegional } from "@/components/regional/RegionalProvider";
import { authCopy } from "@/lib/regional/auth-copy";
import { routeAuthError } from "@/lib/auth/auth-error-routing";
import { looksLikeMobileNumber, normalizeMobileNumber } from "@/lib/auth/phone";
import { applySessionPersistence, parkPendingRemember } from "@/lib/auth/session-persistence";

// Owner tab accepts an email OR a mobile number in one field (detected
// from what was typed); the employee tab keeps Profile ID sign-in.
type LoginMethod = "owner" | "staff";

// Slice S1 — offline sign-in: the installed desktop app shows a plain
// "Internet connection required" message instead of letting the sign-in
// attempt fail with a raw network error. The guard below (desktop only)
// refuses every auth submit while offline; the web app is unchanged.
function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/** Desktop-only offline guard for an auth submit. Returns true when the submit may proceed. */
function authSubmitAllowed(online: boolean, setError: (message: string | null) => void, message: string): boolean {
  if (isDesktopApp() && !online) {
    setError(message);
    return false;
  }
  return true;
}

type NativeWebViewBridge = {
  postMessage: (message: string) => void;
};

const postToTradeOSMobile = (payload: Record<string, unknown>): boolean => {
  if (typeof window === "undefined") return false;
  const bridge = (window as typeof window & { ReactNativeWebView?: NativeWebViewBridge }).ReactNativeWebView;
  if (!bridge) return false;
  bridge.postMessage(JSON.stringify(payload));
  return true;
};

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type AuthView = "signin" | "signup" | "forgot" | "verify" | "reset-sent";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "ghost" | "link";
  size?: "md" | "lg";
}

export function Button({ className, variant = "primary", size = "md", ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 w-full",
        variant === "primary" && "auth-submit bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm hover:shadow-md",
        variant === "outline" && "border border-input bg-background text-foreground hover:bg-muted",
        variant === "ghost" && "text-foreground hover:bg-muted",
        variant === "link" && "text-primary underline-offset-4 hover:underline w-auto",
        size === "md" && "h-11 px-5 text-sm",
        size === "lg" && "h-12 px-6 text-base",
        className
      )}
      {...props}
    />
  );
}

function Field({ label, icon, error, className, id, ...props }: {
  label: string;
  icon?: ReactNode;
  error?: string | null;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = React.useId();
  const inputId = id || generatedId;
  return (
    <div className="grid gap-2">
      <label htmlFor={inputId} className="text-sm font-medium text-foreground">{label}</label>
      <div className="relative">
        {icon && (
          <div className="absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
            {icon}
          </div>
        )}
        <input
          id={inputId}
          aria-invalid={!!error}
          aria-describedby={error ? inputId + "-error" : undefined}
          className={cn(
            "flex h-12 w-full rounded-lg border bg-card px-4 py-2 text-base text-foreground transition-all placeholder:text-muted-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            icon && "ps-10",
            error && "border-destructive focus-visible:ring-destructive",
            !error && "border-input",
            className
          )}
          {...props}
        />
      </div>
      {error && (
        <p role="alert" id={inputId + "-error"} className="text-xs text-destructive flex items-center gap-1">
          <AlertCircle className="size-3" />
          {error}
        </p>
      )}
    </div>
  );
}

function PasswordField({ label, error, ...props }: {
  label: string;
  error?: string | null;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const { t, language } = useRegional();
  const [caps, setCaps] = useState(false);
  const [show, setShow] = useState(false);
  const generatedId = React.useId();
  return (
    <div className="grid gap-2">
      <label htmlFor={generatedId} className="text-sm font-medium text-foreground">{label}</label>
      <div className="relative" data-auth-private>
        <div className="absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">
          <Lock className="size-4" />
        </div>
        <input
          id={generatedId}
          onKeyUp={event => setCaps(event.getModifierState("CapsLock"))}
          onBlur={() => setCaps(false)}
          type={show ? "text" : "password"}
          className={cn(
            "flex h-12 w-full rounded-lg border bg-card px-4 py-2 ps-10 pe-12 text-base text-foreground transition-all placeholder:text-muted-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            error && "border-destructive focus-visible:ring-destructive",
            !error && "border-input",
          )}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShow(s => !s)}
          className="absolute inset-y-0 end-0 grid min-h-11 min-w-11 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
          aria-pressed={show}
          aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {caps && <p role="status" className="text-sm text-body">{authCopy[language].caps}</p>}
      {error && (
        <p className="text-xs text-destructive flex items-center gap-1">
          <AlertCircle className="size-3" />
          {error}
        </p>
      )}
    </div>
  );
}

function Checkbox({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = React.useId();
  return (
    <label htmlFor={id} className="group flex min-h-11 cursor-pointer items-center gap-2 rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring">
      <div className={cn(
        "size-5 rounded-sm border-2 flex items-center justify-center transition-colors shrink-0",
        checked ? "bg-primary border-primary" : "border-input group-hover:border-muted-foreground"
      )}>
        {checked && <CheckCircle2 className="size-3 text-primary-foreground" />}
      </div>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span className="text-sm text-body">{label}</span>
    </label>
  );
}

function Alert({ variant = "error", children }: { variant?: "error" | "success" | "warning"; children: ReactNode }) {
  return (
    <div role={variant === "error" ? "alert" : "status"} className={cn(
      "flex items-start gap-2 rounded-lg p-3 text-sm",
      variant === "error" && "bg-destructive-bg text-destructive",
      variant === "success" && "bg-success/10 text-success",
      variant === "warning" && "bg-warning/10 text-warning-text",
    )}>
      <AlertCircle className="size-4 mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function SignInForm({ onNavigate }: { onNavigate: (view: AuthView, data?: { email?: string }) => void }) {
  const { t, language } = useRegional();
  const copy = authCopy[language];
  const router = useRouter();
  const [method, setMethod] = useState<LoginMethod>("owner");
  const [identifier, setIdentifier] = useState("");
  const ownerAuthMethod = looksLikeMobileNumber(identifier) ? "mobile" : "email";
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnlineStatus();

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Slice S1 (desktop only): a new sign-in while offline is refused
    // with a plain message — it cannot succeed without the server.
    if (!authSubmitAllowed(online, setError, t('offline.internetRequired'))) return;
    setLoading(true);
    let navigating = false;
    try {
      if (method === "staff") {
        if (!loginId.trim() || !password) throw new Error(t('auth.enterProfileIdPassword'));
        // Slice 2 (HYBRID): the staff login CLOUD route runs on Vercel —
        // the desktop's local server has no service key and would 500.
        // On the web this is the same relative call as before.
        const data = await staffLoginViaCloud({ loginId: loginId.trim(), password });
        if (!data.ok) throw new Error(data.error || t('auth.signInFailed'));
        if (!data.accessToken || !data.refreshToken) throw new Error(t('auth.signInFailed'));
        const { error: setSessionError } = await supabase.auth.setSession({
          access_token: data.accessToken,
          refresh_token: data.refreshToken,
        });
        if (setSessionError) throw setSessionError;
      } else if (ownerAuthMethod === "mobile") {
        // Mobile + password (no OTP): resolved and checked server-side
        // with the same lockout as Profile-ID sign-in.
        const phone = normalizeMobileNumber(identifier);
        if (!phone) throw new Error(copy.invalidMobile);
        const data = await mobileLoginViaCloud({ phone, password });
        if (!data.ok) throw new Error(data.error || t('auth.signInFailed'));
        if (!data.accessToken || !data.refreshToken) throw new Error(t('auth.signInFailed'));
        const { error: setSessionError } = await supabase.auth.setSession({
          access_token: data.accessToken,
          refresh_token: data.refreshToken,
        });
        if (setSessionError) throw setSessionError;
      } else {
        if (!identifier.includes("@")) {
          throw new Error(/^[+\d][\d\s\-()]*$/.test(identifier.trim()) ? copy.invalidMobile : t('auth.enterEmail'));
        }
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: identifier.trim(), password });
        if (signInError) throw signInError;
      }

      const { data: userData } = await supabase.auth.getUser();
      let role: string | null = null;
      if (userData?.user) {
        // Keep-me-signed-in deadline: ticked 30 days, unticked 8 hours.
        applySessionPersistence(userData.user.id, rememberMe);
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", userData.user.id)
          .maybeSingle();
        role = profile?.role ?? null;
        await authorizedFetch("/api/identity/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            register: true,
            deviceName: typeof navigator === "undefined" ? "Web browser" : navigator.userAgent.slice(0, 120),
            rememberDevice: rememberMe,
          }),
        }).catch(() => undefined);
      }

      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        postToTradeOSMobile({
          type: "tradeos-auth-session",
          accessToken: sessionData.session.access_token,
          refreshToken: sessionData.session.refresh_token,
          role,
          accountMode: method === "staff" ? "employee" : "owner",
        });
      }

      navigating = true;
      router.replace(method === "staff" && role !== "owner" ? "/salesman" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.signInFailed'));
    } finally {
      if (!navigating) setLoading(false);
    }
  }, [method, identifier, ownerAuthMethod, loginId, password, rememberMe, router, t, online, copy.invalidMobile]);

  const message = error && /^Mobile number ya password/i.test(error)
    ? copy.invalidMobileCredentials
    : error && /invalid (login credentials|profile id)|incorrect password|^Profile ID ya password/i.test(error)
      ? copy.invalid
      : error;
  const routed = routeAuthError(
    message,
    method === "staff" ? "staff" : ownerAuthMethod,
    { email: t('auth.email'), profileId: t('auth.profileId'), mobile: copy.mobile },
  );

  return (
    <form onSubmit={handleSubmit} autoComplete="on" className="auth-signin animate-slideUp">
      <h1 className="mb-3 text-2xl font-semibold text-foreground">{t('auth.signInToTradeOs')}</h1>

      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted p-1 mb-3">
        {([
          { key: "owner", label: copy.owner },
          { key: "staff", label: copy.employee },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={method === tab.key}
            onClick={() => { setMethod(tab.key); setError(null); }}
            className={cn(
              "min-h-11 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              method === tab.key
                ? "bg-card text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3">
        {method === "owner" ? (
          <Field
            label={copy.emailOrMobile}
            type="text"
            inputMode="email"
            placeholder="m@example.com / 0300 1234567"
            required
            name="identifier"
            autoComplete="username"
            dir="ltr"
            value={identifier}
            onChange={e => setIdentifier(e.target.value)}
            icon={ownerAuthMethod === "mobile" ? <Phone className="size-4" /> : <Mail className="size-4" />}
            error={routed.emailFieldError ?? routed.mobileFieldError}
          />
        ) : (
          <div className="space-y-1"><Field
            label={t('auth.profileId')}
            type="text"
            placeholder="ALI01"
            name="profileId"
            required
            autoComplete="username"
            value={loginId}
            onChange={e => setLoginId(e.target.value)}
            icon={<User className="size-4" />}
            error={routed.profileFieldError}
          />
          <p className="text-xs text-body">Use the Profile ID from your employee invitation.</p></div>
        )}
        <PasswordField
          label={t('auth.signin.password')}
          required
          name="password"
          autoComplete="current-password"
          placeholder={t('auth.enterPassword')}
          value={password}
          onChange={e => setPassword(e.target.value)}
        />

        <div className="flex flex-wrap items-start justify-between gap-x-3">
          <div>
            <Checkbox label={t('auth.keepSignedIn')} checked={rememberMe} onChange={setRememberMe} />
            <p role="status" className="text-xs text-muted-foreground">
              {rememberMe ? copy.remembered : copy.standard}
            </p>
          </div>
          {/* Sunday small fix — password recovery does not work from
              the desktop (Slice 1b is not on production): hide the
              link there. The web sign-in keeps it. */}
          {method === "owner" && !isDesktopApp() && (
            <button type="button" onClick={() => onNavigate("forgot", { email: identifier.includes("@") ? identifier : "" })} className="text-sm text-primary hover:text-primary-hover transition-colors">
              {t('auth.forgotPassword')}
            </button>
          )}
        </div>

        {method === "staff" && <p className="text-sm text-body">{copy.help}</p>}

        {routed.banner && <Alert>{routed.banner}</Alert>}

        <Button type="submit" disabled={loading} size="lg">
          {loading ? <Loader2 className="size-4 animate-spin" /> : null}
          {loading ? t('auth.signingIn') : t('auth.signin.submit')}
        </Button>
      </div>

      {method === "owner" && <>
      <div className="relative my-2">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-card px-3 text-xs text-light-text">{copy.or}</span>
        </div>
      </div>

      <GoogleButton rememberMe={rememberMe} />

      <p className="text-center text-sm text-body mt-1">
        {t('auth.signin.noAccount')}{" "}
        <button type="button" onClick={() => onNavigate("signup")} className="text-primary hover:text-primary-hover font-medium transition-colors">
          {t('auth.signUp')}
        </button>
      </p>
      </>}
    </form>
  );
}

function SignUpForm({ onNavigate }: { onNavigate: (view: AuthView, data?: { email?: string }) => void }) {
  const { t, language } = useRegional();
  const copy = authCopy[language];
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnlineStatus();

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Slice S1 (desktop only): no auth action can succeed offline.
    if (!authSubmitAllowed(online, setError, t('offline.internetRequired'))) return;

    if (password !== confirmPassword) {
      setError(t('auth.passwordsMismatch'));
      return;
    }
    const normalizedMobile = mobile.trim() ? normalizeMobileNumber(mobile) : null;
    if (mobile.trim() && !normalizedMobile) {
      setError(copy.invalidMobile);
      return;
    }

    setLoading(true);
    try {
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            organization_name: `${fullName.trim().split(" ")[0]}'s Business`,
            // Registered for mobile + password sign-in (no OTP); the
            // provision route copies it onto the owner profile.
            ...(normalizedMobile ? { phone: normalizedMobile } : {}),
          },
          // Desktop only: without this Supabase uses the Site URL (the
          // web app), so the verification link opens the browser and
          // the desktop app stays stuck on the verify screen. The web
          // flow passes undefined — unchanged.
          emailRedirectTo: isDesktopApp()
            ? DESKTOP_AUTH_CALLBACK_URL
            : undefined,
        },
      });
      if (signUpError) throw signUpError;
      onNavigate("verify", { email });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.signUpFailed'));
    } finally {
      setLoading(false);
    }
  }, [fullName, email, mobile, password, confirmPassword, router, onNavigate, t, online, copy.invalidMobile]);

  return (
    <form onSubmit={handleSubmit} autoComplete="on" className="animate-slideUp">
      <div className="text-center mb-6">
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('auth.signup.title')}</h1>
        <p className="text-body text-sm mt-2">{t('auth.getStartedFree')}</p>
      </div>

      <div className="grid gap-4">
        <Field
          label={t('auth.fullName')}
          type="text"
          placeholder={t("auth.fullName")}
          required
          autoComplete="name"
          value={fullName}
          onChange={e => setFullName(e.target.value)}
          icon={<User className="size-4" />}
        />
        <Field
          label={t('auth.email')}
          type="email"
          placeholder="m@example.com"
          required
          autoComplete="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          icon={<Mail className="size-4" />}
        />
        <div className="space-y-1">
          <Field
            label={copy.mobileOptional}
            type="tel"
            inputMode="tel"
            placeholder="0300 1234567"
            autoComplete="tel"
            dir="ltr"
            value={mobile}
            onChange={e => setMobile(e.target.value)}
            icon={<Phone className="size-4" />}
          />
          <p className="text-xs text-body">{copy.mobileHelp}</p>
        </div>
        <PasswordField
          label={t('auth.signin.password')}
          required
          autoComplete="new-password"
          placeholder={t('auth.createPassword')}
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        <PasswordField
          label={t('auth.confirmPassword')}
          required
          autoComplete="new-password"
          placeholder={t('auth.confirmPasswordPlaceholder')}
          value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
        />

        {error && <Alert>{error}</Alert>}

        <Button type="submit" disabled={loading} size="lg">
          {loading ? <Loader2 className="size-4 animate-spin" /> : null}
          {loading ? t('auth.creatingAccount') : t('auth.signup.submit')}
        </Button>
      </div>

      <div className="relative my-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-card px-3 text-xs text-light-text">{t('auth.orContinueWith')}</span>
        </div>
      </div>

      <GoogleButton />

      <p className="text-center text-sm text-body mt-6">
        {t('auth.signup.hasAccount')}{" "}
        <button type="button" onClick={() => onNavigate("signin")} className="text-primary hover:text-primary-hover font-medium transition-colors">
          {t('auth.signup.signinLink')}
        </button>
      </p>
    </form>
  );
}

function ForgotPasswordForm({ onNavigate, initialEmail }: { onNavigate: (view: AuthView, data?: { email?: string }) => void; initialEmail?: string }) {
  const { t } = useRegional();
  const [email, setEmail] = useState(initialEmail || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnlineStatus();

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Slice S1 (desktop only): no auth action can succeed offline.
    if (!authSubmitAllowed(online, setError, t('offline.internetRequired'))) return;
    if (!email) { setError(t('auth.enterEmail')); return; }
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        // Desktop only: the web origin is a random loopback port per
        // launch, so the recovery link must come back through the
        // aankh:// deep link instead. Web flow unchanged.
        redirectTo: isDesktopApp()
          ? DESKTOP_AUTH_RECOVERY_CALLBACK_URL
          : `${window.location.origin}/auth/callback?type=recovery`,
      });
      if (resetError) throw resetError;
      onNavigate("reset-sent", { email });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.resetLinkFailed'));
    } finally {
      setLoading(false);
    }
  }, [email, onNavigate, t, online]);

  return (
    <form onSubmit={handleSubmit} className="animate-slideUp">
      <div className="text-center mb-6">
        <div className="mx-auto mb-4 size-14 rounded-full bg-primary-light flex items-center justify-center">
          <Lock className="size-6 text-primary" />
        </div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('auth.forgotPassword')}</h1>
        <p className="text-body text-sm mt-2">{t('auth.forgotSubtitle')}</p>
      </div>

      <div className="grid gap-4">
        <Field
          label={t('auth.email')}
          type="email"
          placeholder="m@example.com"
          required
          autoComplete="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          icon={<Mail className="size-4" />}
          error={error}
        />

        <Button type="submit" disabled={loading} size="lg">
          {loading ? <Loader2 className="size-4 animate-spin" /> : null}
          {loading ? t('auth.sending') : t('auth.sendResetLink')}
        </Button>
      </div>

      <button type="button" onClick={() => onNavigate("signin")} className="flex items-center justify-center gap-2 text-sm text-body hover:text-foreground transition-colors mt-6 mx-auto">
        <ArrowLeft className="rtl:rotate-180 size-4" />
        {t('auth.backToSignIn')}
      </button>
    </form>
  );
}

function VerifyEmail({ email, onNavigate }: { email?: string; onNavigate: (view: AuthView, data?: { email?: string }) => void }) {
  const { t } = useRegional();
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  const handleResend = useCallback(async () => {
    if (!email) return;
    setResending(true);
    try {
      // Same desktop seam as sign-up: the resent link must come back
      // to the app, not the web Site URL.
      await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: isDesktopApp()
            ? DESKTOP_AUTH_CALLBACK_URL
            : undefined,
        },
      });
      setResent(true);
    } catch {
      // silently fail
    } finally {
      setResending(false);
    }
  }, [email]);

  return (
    <div className="animate-slideUp">
      <div className="text-center mb-6">
        <div className="mx-auto mb-4 size-14 rounded-full bg-primary-light flex items-center justify-center">
          <Mail className="size-6 text-primary" />
        </div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('auth.verifyEmail')}</h1>
        {email && (
          <p className="text-body text-sm mt-2">
            {t("auth.verificationSent")} · <span className="font-medium text-foreground" dir="ltr">{email}</span>
          </p>
        )}
      </div>

      <Alert variant="warning">
        {t('auth.didntReceive')}
      </Alert>

      <div className="mt-6 grid gap-3">
        <Button variant="outline" onClick={handleResend} disabled={resending || resent}>
          {resending ? <Loader2 className="size-4 animate-spin" /> : null}
          {resent ? t('auth.verificationSent') : t('auth.resendVerification')}
        </Button>
      </div>

      <button type="button" onClick={() => onNavigate("signin")} className="flex items-center justify-center gap-2 text-sm text-body hover:text-foreground transition-colors mt-6 mx-auto">
        <ArrowLeft className="rtl:rotate-180 size-4" />
        {t('auth.backToSignIn')}
      </button>
    </div>
  );
}

function ResetSent({ email, onNavigate }: { email?: string; onNavigate: (view: AuthView) => void }) {
  const { t } = useRegional();
  return (
    <div className="animate-slideUp">
      <div className="text-center mb-6">
        <div className="mx-auto mb-4 size-14 rounded-full bg-primary-light flex items-center justify-center">
          <CheckCircle2 className="size-6 text-primary" />
        </div>
        <h1 className="font-heading font-bold text-2xl text-foreground">{t('auth.checkInbox')}</h1>
        {email && (
          <p className="text-body text-sm mt-2">
            {t("auth.checkInboxInstructions")} <span className="font-medium text-foreground" dir="ltr">{email}</span>.
            {t('auth.checkInboxInstructions')}
          </p>
        )}
      </div>

      <Button onClick={() => onNavigate("signin")} size="lg">
        {t('auth.backToSignIn')}
      </Button>
    </div>
  );
}

function GoogleButton({ rememberMe = false }: { rememberMe?: boolean }) {
  const { t } = useRegional();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnlineStatus();

  const handleClick = useCallback(async () => {
    setError(null);
    // Slice S1 (desktop only): a new sign-in while offline is refused
    // with a plain message — it cannot succeed without the server.
    if (!authSubmitAllowed(online, setError, t('offline.internetRequired'))) return;
    // Google leaves the page; park the keep-me-signed-in tick so the
    // deadline guard stamps 30 days / 8 hours when the session lands.
    parkPendingRemember(rememberMe);
    setLoading(true);
    try {
      if (postToTradeOSMobile({ type: "tradeos-google-sign-in" })) {
        setLoading(false);
        return;
      }
      // Desktop only: the local server binds a random loopback port
      // per launch, so the web redirectTo (window.location.origin) is
      // a per-launch origin Supabase cannot match — after Google the
      // app returned to the login page with no session. Instead the
      // provider URL opens in the SYSTEM browser (skipBrowserRedirect
      // keeps the PKCE verifier in this renderer) and Supabase
      // redirects to aankh://auth/callback, which the shell forwards
      // to the listener for the code exchange. Web flow unchanged.
      if (isDesktopApp()) {
        const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: DESKTOP_AUTH_CALLBACK_URL,
            skipBrowserRedirect: true,
          },
        });
        if (oauthError) throw oauthError;
        if (!data?.url) throw new Error(t("auth.googleFailed"));
        const bridge = desktopAuthBridge();
        if (!bridge) throw new Error(t("auth.googleFailed"));
        await bridge.openExternal(data.url);
        // Back to idle: the user completes sign-in in the browser and
        // returns via the deep link; if they cancel instead, the
        // button must be usable again.
        setLoading(false);
        return;
      }
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.googleFailed'));
      setLoading(false);
    }
  }, [t, online, rememberMe]);

  return (
    <div className="grid gap-2">
      <Button variant="outline" type="button" onClick={handleClick} disabled={loading}>
        {loading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <svg className="size-4" viewBox="0 0 24 24" fill="none">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
        )}
        {loading ? t('auth.connecting') : t('auth.signin.google')}
      </Button>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

interface AuthUIProps {
  defaultMode?: "signin" | "signup";
}

export function AuthUI({ defaultMode = "signin" }: AuthUIProps) {
  const { t, language } = useRegional();
  const [sessionExpired] = useState(
    () => typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("expired") === "1",
  );
  const [view, setView] = useState<AuthView>(defaultMode);
  const [email, setEmail] = useState<string>("");
  const online = useOnlineStatus();

  const handleNavigate = useCallback((newView: AuthView, data?: { email?: string }) => {
    if (data?.email) setEmail(data.email);
    setView(newView);
  }, []);

  return (
    <div className="grid gap-4">
      <style>{`
        input[type="password"]::-ms-reveal,
        input[type="password"]::-ms-clear { display: none; }
      `}</style>


      <div key={view} className="aankh-auth-card">
        {/* Slice S1 (desktop only): a cold start with no prior sign-in
            shows this instead of a sign-in form that cannot work —
            signing in needs the server. The message clears itself when
            the network returns. */}
        {isDesktopApp() && !online && (
          <div className="mb-4">
            <Alert variant="warning">{t('offline.internetRequired')}</Alert>
          </div>
        )}
        {sessionExpired && view === "signin" && (
          <div className="mb-4">
            <Alert variant="warning">{authCopy[language].sessionExpired}</Alert>
          </div>
        )}
        {view === "signin" && <SignInForm onNavigate={handleNavigate} />}
        {view === "signup" && <SignUpForm onNavigate={handleNavigate} />}
        {view === "forgot" && <ForgotPasswordForm onNavigate={handleNavigate} initialEmail={email} />}
        {view === "verify" && <VerifyEmail email={email} onNavigate={handleNavigate} />}
        {view === "reset-sent" && <ResetSent email={email} onNavigate={handleNavigate} />}
      </div>

    </div>
  );
}
