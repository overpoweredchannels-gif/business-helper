"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { clearIdentityCache } from "@/lib/offline/identity-cache";
import {
  applySessionPersistence,
  clearSessionPersistence,
  consumePendingRemember,
  isSessionDeadlineExpired,
  readSessionDeadline,
} from "@/lib/auth/session-persistence";

/**
 * Enforces the "Keep me signed in" deadline (ticked 30 days, unticked
 * 8 hours — see src/lib/auth/session-persistence.ts). Mounted once in the
 * root layout so it is alive on every route:
 *
 * - a Google sign-in's parked tick is consumed when its session lands;
 * - when the deadline passes (checked on mount, on tab refocus, and once
 *   a minute while the app stays open) the session is signed out locally,
 *   the offline identity cache is cleared so a cold start cannot restore
 *   the user, and the app goes to the styled /login with an expired note;
 * - any sign-out (header, salesman, supervisor) clears the deadline, so
 *   the next user on a shared shop computer starts from their own tick.
 *
 * Sessions with no deadline record (signed in before this shipped) are
 * left alone until their next sign-in stamps one.
 */
export default function SessionDeadlineGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const expiringRef = useRef(false);
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;

    const expire = async () => {
      if (expiringRef.current) return;
      expiringRef.current = true;
      clearSessionPersistence();
      clearIdentityCache();
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // Local sign-out failing must not trap the user in an expired
        // session; the proxy also clears the auth cookies on navigation.
      }
      const alreadyNoted = new URLSearchParams(window.location.search).get("expired") === "1";
      if (!cancelled && !alreadyNoted) {
        router.replace("/login?expired=1");
      }
      expiringRef.current = false;
    };

    const check = async () => {
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const userId = data.session?.user?.id ?? null;
      if (!userId) return;

      // Google (web redirect or desktop deep link) lands here with a
      // session and a parked tick; stamp its deadline now.
      const pending = consumePendingRemember();
      if (pending !== null) {
        applySessionPersistence(userId, pending);
        return;
      }

      const record = readSessionDeadline();
      if (!record) return; // grandfathered pre-deadline session
      if (record.userId !== userId) {
        // A different user signed in without stamping (another tab's
        // legacy flow); the stale record must not expire their session.
        clearSessionPersistence();
        return;
      }
      if (isSessionDeadlineExpired(record)) await expire();
    };

    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        clearSessionPersistence();
        return;
      }
      if (event === "SIGNED_IN" && session?.user?.id) {
        const pending = consumePendingRemember();
        if (pending !== null) applySessionPersistence(session.user.id, pending);
      }
    });

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      subscription.unsubscribe();
    };
  }, [router]);

  return null;
}
