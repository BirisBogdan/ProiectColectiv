import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { loginPath } from "@/features/dorm/lib/auth";
import { dormDataSource } from "@/features/dorm/lib/data-source";

// TODO-41: runs before every /dorm request (proxy.ts is the new name of middleware.ts in our
// Next.js version). It refreshes the Supabase session cookies and sends a request without a
// session to /login?next=<the page>. TODO-75 adds /admin, /rooms/requests and
// /rooms/[id]/request; /rooms and /rooms/[id] stay public: the matcher does not include them.
//
// It only acts when the dorm pages use Supabase, NEXT_PUBLIC_DORM_DATA_SOURCE=supabase
// (features/dorm/lib/data-source.ts). On the demo mocks (the default, TODO-51), the demo
// session lives in the browser, where this file cannot see it, and redirecting would lock
// the demo out.
// When the pages switch, this becomes the default (see CLAUDE.md §6).

function dormAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    dormDataSource(env.NEXT_PUBLIC_DORM_DATA_SOURCE) === "supabase" &&
    Boolean(env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
}

export async function proxy(request: NextRequest) {
  if (!dormAuthEnabled()) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
        },
      },
    },
  );

  // getUser() asks Supabase Auth, so a forged or revoked cookie does not count as signed in.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const { pathname, search } = request.nextUrl;
    const redirect = NextResponse.redirect(new URL(loginPath(`${pathname}${search}`), request.url));
    // Keep any cookie the refresh above cleared, so a stale session is not sent again.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    "/dorm",
    "/dorm/:path*",
    "/admin",
    "/admin/:path*",
    "/rooms/requests",
    "/rooms/:id/request",
  ],
};
