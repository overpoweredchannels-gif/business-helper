"use client";

import { Loader2 } from "lucide-react";
import { AuthFrame } from "@/components/branding/AuthFrame";

/**
 * The signed-out gate shown at "/" while auth resolves and after
 * sign-out, before the redirect to /login lands. It renders the same
 * styled auth frame/card as /login — previously this was a bare
 * unstyled line of text with a plain link, which is what users saw
 * after signing out. Callers must import src/app/(auth)/auth.css.
 */
export function SignedOutGate({
  resolving,
  resolvingLabel,
  signInLabel,
}: {
  resolving: boolean;
  resolvingLabel: string;
  signInLabel: string;
}) {
  return (
    <AuthFrame>
      <div className="aankh-auth-card grid gap-3 text-center">
        <p role="status" className="flex items-center justify-center gap-2 text-sm text-body">
          {resolving && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {resolvingLabel}
        </p>
        {!resolving && (
          <a
            href="/login"
            className="auth-submit inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {signInLabel}
          </a>
        )}
      </div>
    </AuthFrame>
  );
}
