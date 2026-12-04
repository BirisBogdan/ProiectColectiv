import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// The Supabase client for the browser (TODO-41). It keeps the session in cookies, so the
// server (proxy.ts, route handlers) sees the same signed-in user. Sign-in is email OTP or
// magic link only, for @stud.ubbcluj.ro (the before-user-created hook enforces it).
//
// Same URL and anon key as lib/supabase/server.ts: the key is public by design, RLS is what
// protects the data. lib/supabase/browser.ts (TODO-35) is a different client: no session,
// only for the public live check-in counts, and null without Supabase configured.

export type SessionBrowserSupabase = SupabaseClient<Database>;

let client: SessionBrowserSupabase | undefined;

/** One client per tab, holding the signed-in user's session. */
export function createBrowserSupabase(): SessionBrowserSupabase {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY " +
        "in apps/web/.env.local (see apps/web/.env.example).",
    );
  }
  client = createBrowserClient<Database>(url, key);
  return client;
}
