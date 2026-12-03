import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/features/dorm/lib/auth";

// The magic link from the sign-in email lands here with ?code=...&next=...
// TODO-41: exchange the code for a session with the server client
// (supabase.auth.exchangeCodeForSession(code)) and redirect to `next` on success.
// Until then (demo mocks, no Supabase) the link cannot sign anyone in: it sends the user to
// the login form, which keeps `next`, with a message to use the code instead.
export function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const login = new URL("/login", request.nextUrl.origin);
  login.searchParams.set("next", next);
  login.searchParams.set("error", "link");
  return NextResponse.redirect(login);
}
