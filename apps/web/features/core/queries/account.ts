import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import { PHOTO_BUCKET } from "@/features/dorm/queries/reports";

// TODO-62: "Șterge-mi contul" (CLAUDE.md §3.10). What is deleted and what is only anonymised
// lives in the database (migration delete_my_account). The one step SQL cannot do is removing
// files from Storage, so this wrapper removes the photos of the user's maintenance reports first;
// delete_my_account refuses with photos_remaining while any is left. The page is TODO-65.

export type DeleteAccountError = "not_signed_in" | "photos_remaining" | "failed";

export type AccountResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

/**
 * Deletes the signed-in user's account and data. Irreversible: ask for confirmation first.
 * On success the session is gone too (the auth user no longer exists) and the local copy is
 * cleared, so the page should send the user to the start page.
 */
export async function deleteMyAccount(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<AccountResult<null, DeleteAccountError>> {
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims.sub) return { ok: false, error: "not_signed_in" };

  // 1. The report photos, through the Storage API (policy "Authors can delete the photo of
  // their report"). A failure here stops everything: no photo may outlive the account.
  const { data: paths, error: pathsError } = await supabase.rpc("my_report_photo_paths");
  if (pathsError) return { ok: false, error: "failed" };
  if (paths && paths.length > 0) {
    const { error: removeError } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    if (removeError) return { ok: false, error: "photos_remaining" };
  }

  // 2. Everything else, in one transaction.
  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    if (
      error.code === "P0001" &&
      (error.message === "not_signed_in" || error.message === "photos_remaining")
    ) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }

  // 3. The server-side session went with the user; clear the cookies of this browser.
  await supabase.auth.signOut({ scope: "local" });
  return { ok: true, data: null };
}
