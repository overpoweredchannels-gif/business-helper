const has = (error: string, needle: string) => needle.length > 0 && error.includes(needle);

// A field error is one that names its field. Everything else (timeouts, network, server) is banner-only.
export const isEmailFieldError = (error: string, emailLabel: string): boolean =>
  has(error, "email") || has(error, emailLabel);

export const isProfileFieldError = (error: string, profileLabel: string): boolean =>
  has(error, "Profile ID") || has(error, profileLabel);

export const isMobileFieldError = (error: string, mobileLabel: string): boolean =>
  has(error, "Mobile number") || has(error, mobileLabel);

export type AuthMethod = "email" | "mobile" | "staff";

// Route an error to exactly one place: under its field, or in the banner.
// The caller renders routed.emailFieldError / routed.mobileFieldError /
// routed.profileFieldError / routed.banner and nothing else, so an error
// can never show twice. The owner identifier field accepts an email or a
// mobile number, so its error slot is shared: callers pass the combined
// label and render emailFieldError ?? mobileFieldError under that field.
export function routeAuthError(
  error: string | null,
  method: AuthMethod,
  labels: { email: string; profileId: string; mobile?: string },
): {
  emailFieldError: string | null;
  mobileFieldError: string | null;
  profileFieldError: string | null;
  banner: string | null;
} {
  if (!error) {
    return { emailFieldError: null, mobileFieldError: null, profileFieldError: null, banner: null };
  }
  const emailFieldError = method === "email" && isEmailFieldError(error, labels.email) ? error : null;
  const mobileFieldError =
    method === "mobile" && isMobileFieldError(error, labels.mobile ?? "") ? error : null;
  const profileFieldError = method === "staff" && isProfileFieldError(error, labels.profileId) ? error : null;
  const banner = emailFieldError || mobileFieldError || profileFieldError ? null : error;
  return { emailFieldError, mobileFieldError, profileFieldError, banner };
}
