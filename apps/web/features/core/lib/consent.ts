import { loginPath, safeNextPath } from "@/features/dorm/lib/auth";

// TODO-65: where a signed-in user goes when the current privacy policy is not accepted yet. The
// rule itself is in the database (migration consents): without consent every dorm write is
// refused. These redirects only make sure people see the text before they hit that refusal.

/** "/consent?next=/dorm/laundry": the consent page, and where to go after accepting. */
export function consentPath(next: string): string {
  return `/consent?next=${encodeURIComponent(safeNextPath(next))}`;
}

/** Where to go after accepting. Never back to the consent page itself. */
export function afterConsentPath(next: string | null | undefined): string {
  const path = safeNextPath(next);
  return path === "/consent" || /^\/consent[/?#]/.test(path) ? safeNextPath(null) : path;
}

/** "unknown" = the status could not be read. */
export type ConsentState = "loading" | "missing" | "accepted" | "unknown";

export type Gate = { show: true } | { show: false; redirectTo: string | null };

/**
 * What a page that needs a session and the consent does. `signedIn` is undefined while the
 * session is not known yet. An unreadable consent status lets the page through: the database
 * still refuses the writes, and a network error must not lock someone out of their bookings.
 */
export function pageGate(
  signedIn: boolean | undefined,
  consent: ConsentState,
  currentPath: string,
): Gate {
  if (signedIn === undefined) return { show: false, redirectTo: null };
  if (!signedIn) return { show: false, redirectTo: loginPath(currentPath) };
  if (consent === "loading") return { show: false, redirectTo: null };
  if (consent === "missing") return { show: false, redirectTo: consentPath(currentPath) };
  return { show: true };
}

/**
 * Did the user type the confirmation word? Case, spaces around it and Romanian diacritics do not
 * matter, so "șterge" counts as "STERGE".
 */
export function matchesConfirmWord(typed: string, word: string): boolean {
  const plain = (value: string) =>
    value
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .trim()
      .toUpperCase();
  return plain(typed) === plain(word);
}
