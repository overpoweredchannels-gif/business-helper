/** Identical notices (e.g. a stale pre-repair schema error stored by
 * two drains) must show once, never as duplicate toasts. */
export function dedupeQueueNotices(notices: string[]): string[] {
  return [...new Set(notices)];
}
