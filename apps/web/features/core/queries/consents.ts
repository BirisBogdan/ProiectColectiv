import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-61: consent to the privacy policy (docs/privacy-policy.md, CLAUDE.md §3.10). The rule
// lives in the database (migration consents): without consent to the current version, every dorm
// write is refused with consent_required. These wrappers are for the consent page (TODO-65):
// ask whether the user has accepted, and record that they accept.

/** Where the user stands with the privacy policy. */
export interface ConsentStatus {
  /** The version of the text the user must accept, e.g. "2026-12". */
  currentVersion: string;
  /** When the user accepted that version (ISO timestamp), or null if not yet. */
  acceptedAt: string | null;
  /** acceptedAt !== null: the dorm pages can be used. */
  accepted: boolean;
}

export type AcceptConsentError = "not_signed_in" | "invalid_version" | "failed";

/** The database error key every dorm write raises without consent. */
export const CONSENT_REQUIRED = "consent_required";

export type ConsentResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

/** True for the error the dorm functions raise when the user has not accepted the policy. */
export function isConsentRequired(error: { code?: string; message: string } | null): boolean {
  return error?.code === "P0001" && error.message === CONSENT_REQUIRED;
}

/**
 * The signed-in user's consent status; null when nobody is signed in. Throws if the database
 * cannot be read, like the other queries.
 */
export async function getConsentStatus(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<ConsentStatus | null> {
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims.sub) return null;

  const { data, error } = await supabase.rpc("my_consent_status");
  if (error) throw new Error(`getConsentStatus: ${error.message}`);
  const row = data?.[0];
  if (!row) throw new Error("getConsentStatus: no row");
  const acceptedAt = row.accepted_at ?? null;
  return { currentVersion: row.current_version, acceptedAt, accepted: acceptedAt !== null };
}

/**
 * Records that the signed-in user accepts `version` of the policy. Pass the version the page
 * showed: if the text changed in the meantime the answer is invalid_version, and the page must
 * show the new text first. Accepting again is fine and keeps the first time.
 */
export async function acceptConsent(
  version: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<ConsentResult<{ acceptedAt: string }, AcceptConsentError>> {
  const { data, error } = await supabase.rpc("accept_consent", { p_version: version });
  if (error) {
    if (
      error.code === "P0001" &&
      (error.message === "not_signed_in" || error.message === "invalid_version")
    ) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }
  if (!data) return { ok: false, error: "failed" };
  return { ok: true, data: { acceptedAt: data } };
}
