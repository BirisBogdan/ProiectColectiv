// Sign-in helpers shared by the login page and the auth callback (TODO-51).

export const STUDENT_DOMAIN = "stud.ubbcluj.ro";
export const STAFF_DOMAIN = "ubbcluj.ro";

function hasExactDomain(email: string, domain: string): boolean {
  const value = email.trim().toLowerCase();
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return false;
  if (/\s/.test(value)) return false;
  return value.slice(at + 1) === domain;
}

/**
 * Convenience check for the login form only: the rule itself is the before-user-created
 * hook of TODO-41 (CLAUDE.md §3.1). Exactly one "@", something before it, and a domain that
 * is exactly stud.ubbcluj.ro, whatever the case: x@stud.ubbcluj.ro.evil.com and x@ubbcluj.ro
 * are refused.
 */
export function isStudentEmail(email: string): boolean {
  return hasExactDomain(email, STUDENT_DOMAIN);
}

/**
 * Convenience check for the login form only (TODO-68): exact `@ubbcluj.ro` domain.
 * The real rule lives in the before-user-created hook, which only accepts addresses listed in
 * `public.staff_allowlist`, never the whole `@ubbcluj.ro` domain.
 */
export function isStaffEmail(email: string): boolean {
  return hasExactDomain(email, STAFF_DOMAIN);
}

export const STAFF_DOMAIN = "ubbcluj.ro";

/**
 * TODO-68/75: a faculty address, exactly @ubbcluj.ro (x@ubbcluj.ro.evil.com and
 * x@cs.ubbcluj.ro are refused). For the login form only: not every @ubbcluj.ro may sign in,
 * only who is on staff_allowlist, and that rule is the hook of TODO-68.
 */
export function isStaffEmail(email: string): boolean {
  const value = email.trim().toLowerCase();
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return false;
  if (/\s/.test(value)) return false;
  return value.slice(at + 1) === STAFF_DOMAIN;
}

/** What the login form lets through: a student address or a faculty one (TODO-75). */
export function isSignInEmail(email: string): boolean {
  return isStudentEmail(email) || isStaffEmail(email);
}

/**
 * The demo staff_allowlist of TODO-68 (its seed), for the mocks only. On Supabase the list is
 * the table, read by the hook.
 */
export const DEMO_STAFF_ALLOWLIST: readonly string[] = ["secretariat.demo@ubbcluj.ro"];

export const DEFAULT_AFTER_LOGIN = "/dorm";
/** Where a faculty_admin lands after signing in without a `next` (TODO-75). */
export const ADMIN_AFTER_LOGIN = "/admin/requests";

/**
 * Where to go after signing in: `next` only when it is a path inside the app. Anything
 * else (another site, "//evil.com", "/\evil.com", "javascript:") falls back to /dorm, so
 * the login link cannot be used to send someone elsewhere.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return DEFAULT_AFTER_LOGIN;
  if (next.startsWith("//") || next.startsWith("/\\")) return DEFAULT_AFTER_LOGIN;
  if (/[\u0000-\u001f]/.test(next)) return DEFAULT_AFTER_LOGIN;
  try {
    const url = new URL(next, "http://app.invalid");
    if (url.origin !== "http://app.invalid") return DEFAULT_AFTER_LOGIN;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
}

/** "/login?next=/dorm/laundry%3Fday%3D..." for a page that needs a session. */
export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(safeNextPath(next))}`;
}

/** Six digits, as the email OTP of TODO-41; spaces typed or pasted are dropped. */
export function normalizeOtp(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}
