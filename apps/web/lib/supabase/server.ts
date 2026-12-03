import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// The Supabase client for route handlers and server components (TODO-31).
//
// It uses the anon key: the room catalog, the timetable and the teaching periods are public
// (migration rooms_public_read, CLAUDE.md §3.2), so no server key is needed and none reaches
// the browser. The URL and the key are the same ones the browser client will use, hence the
// NEXT_PUBLIC_ prefix; the anon key is public by design, RLS is what protects the data.
//
// No session and no cookies yet: there is no sign-in. TODO-41 (login) adds the cookie-aware
// version of this client next to this one, with @supabase/ssr, and keeps this one for public reads.

export type ServerSupabase = SupabaseClient<Database>;

export function createServerSupabase(): ServerSupabase {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY " +
        "in apps/web/.env.local (see apps/web/.env.example), or ROOMS_DATA_SOURCE=demo for the demo data.",
    );
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
