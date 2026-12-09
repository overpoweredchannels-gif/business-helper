const has = (error: string, needle: string) => needle.length > 0 && error.includes(needle);

// A field error is one that names its field. Everything else (timeouts, network, server) is banner-only.
export const isEmailFieldError = (error: string, emailLabel: string): boolean =>
  has(error, "email") || has(error, emailLabel);

export const isProfileFieldError = (error: string, profileLabel: string): boolean =>
  has(error, "Profile ID") || has(error, profileLabel);

export type AuthMethod = "email" | "staff";

// Route an error to exactly one place: under its field, or in the banner.
// The caller renders routed.emailFieldError / routed.profileFieldError /
// routed.banner and nothing else, so an error can never show twice.
export function routeAuthError(
  error: string | null,
  method: AuthMethod,
  labels: { email: string; profileId: string },
): { emailFieldError: string | null; profileFieldError: string | null; banner: string | null } {
  if (!error) return { emailFieldError: null, profileFieldError: null, banner: null };
  const emailFieldError = method === "email" && isEmailFieldError(error, labels.email) ? error : null;
  const profileFieldError = method === "staff" && isProfileFieldError(error, labels.profileId) ? error : null;
  const banner = emailFieldError || profileFieldError ? null : error;
  return { emailFieldError, profileFieldError, banner };
}
