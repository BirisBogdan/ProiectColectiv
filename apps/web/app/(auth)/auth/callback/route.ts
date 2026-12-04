import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/features/dorm/lib/auth";
import { createSessionServerSupabase } from "@/lib/supabase/server";

// The magic link from the sign-in email lands here with ?code=...&next=... (TODO-41).
// The code is exchanged for a session (cookies), then the user goes to `next`, which
// safeNextPath keeps inside the app. Without Supabase configured, or when the code is
// missing, expired or already used, the user goes back to the login form, which keeps
// `next`, with a message to use the 6-digit code instead.
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const code = request.nextUrl.searchParams.get("code");

  if (code && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const supabase = await createSessionServerSupabase();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.nextUrl.origin));
  }

  const login = new URL("/login", request.nextUrl.origin);
  login.searchParams.set("next", next);
  login.searchParams.set("error", "link");
  return NextResponse.redirect(login);
}
