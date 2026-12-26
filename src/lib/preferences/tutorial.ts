// Preferences are scoped to the signed-in user, not a tutorial revision.
// The former completion key remains a read-compatible migration source.
const remembered = new Set<string>();
const key = (id: string) => `tradeos-tutorial-opt-out:${id}`;
const legacyKey = (id: string) => `tradeos-guide-v1:${id}`;
const cookieName = (id: string) => `aankh_tutorial_${encodeURIComponent(id)}`;

export function suppressTutorial(userId: string) {
  remembered.add(userId);
  try { localStorage.setItem(key(userId), "1"); } catch { /* Use the second persistent mechanism. */ }
  try { document.cookie = `${cookieName(userId)}=1; Path=/; Max-Age=34560000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`; } catch { /* Browser may disable persistence. */ }
}

export function shouldAutoShowTutorial(userId: string) {
  if (remembered.has(userId)) return false;
  try {
    if (document.cookie.split(";").some(part => part.trim() === `${cookieName(userId)}=1`)) {
      suppressTutorial(userId);
      return false;
    }
  } catch { /* Check the account-keyed local preference. */ }
  try {
    if (localStorage.getItem(key(userId)) === "1" || localStorage.getItem(legacyKey(userId))) {
      suppressTutorial(userId);
      return false;
    }
    return true;
  } catch {
    // Storage is inaccessible, not evidence of a new user. Fail closed
    // instead of reopening a popup a user may have explicitly dismissed.
    return false;
  }
}
