import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// The Supabase client for the browser (TODO-35: live check-in counts over Realtime).
//
// Same URL and anon key as lib/supabase/server.ts: the anon key is public by design, RLS is what
// protects the data. No session yet (TODO-41 adds sign-in with @supabase/ssr).
//
// Returns null when Supabase is not configured (the demo data, the end-to-end tests): the
// pages then work exactly as before, on their 60-second refresh. Never throws, unlike the
// server client: a page must not break because the live updates are missing.

export type BrowserSupabase = SupabaseClient<Database>;

let client: BrowserSupabase | null | undefined;

export function getBrowserSupabase(): BrowserSupabase | null {
  if (client !== undefined) return client;
  // Written out in full: Next.js inlines NEXT_PUBLIC_ variables only when read like this.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  client =
    url && key
      ? createClient<Database>(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  return client;
}
