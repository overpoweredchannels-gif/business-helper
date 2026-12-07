export type DraftOutcome = "done" | "pending" | "unknown";

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * After an ambiguous failure (timeout / network / "already processed") we never resend, we only look.
 * approve: 'converted' = done, 'approved' = server claim still running (keep waiting),
 * 'pending_approval' seen twice = it truly did not go through. reject: 'rejected' = done.
 */
export async function waitForDraftOutcome(
  readStatus: () => Promise<string | null>,
  action: "approve" | "reject",
  sleep: (ms: number) => Promise<void> = defaultSleep,
  maxAttempts = 10,
  intervalMs = 3000,
): Promise<DraftOutcome> {
  const doneStatus = action === "approve" ? "converted" : "rejected";
  let pendingSeen = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const status = await readStatus();
    if (status === doneStatus) return "done";
    if (status === "pending_approval") {
      pendingSeen += 1;
      if (pendingSeen >= 2) return "pending";
    } else if (!(action === "approve" && status === "approved")) {
      return "unknown";
    }
    await sleep(intervalMs);
  }
  return "unknown";
}

// Ambiguous = we cannot tell whether the server finished the work.
// A TypeError only counts when no HTTP response ever arrived (the fetch
// itself rejected); a TypeError thrown by our own code AFTER a response
// arrived is a code bug, not an ambiguous failure, and must not trigger
// a status check that would run completeDraftReview a second time.
// Platform-level failures (function killed / gateway) arrive as a
// response with a non-JSON body, so 502/503/504 count too. A route-level
// 500 with our JSON message stays a normal error: cleanup ran and
// restorePending restored the status, so nothing is ambiguous.
export function isAmbiguousDraftFailure(i: {
  didTimeOut: boolean; // our client-side abort
  isNetworkTypeError: boolean; // fetch itself rejected (TypeError)
  responseStatus: number | null; // null = no HTTP response ever arrived
  message: string;
}): boolean {
  if (/already processed/i.test(i.message)) return true;
  if (i.responseStatus === null) return i.didTimeOut || i.isNetworkTypeError;
  return i.responseStatus === 502 || i.responseStatus === 503 || i.responseStatus === 504;
}
