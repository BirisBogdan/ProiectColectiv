import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// TODO-41: proxy.ts (redirect /dorm without a session) and the magic-link callback.
// Supabase is replaced by a fake, so these tests need no network and no Docker.

const fake = vi.hoisted(() => ({
  user: null as { id: string } | null,
  exchangeError: null as { message: string } | null,
  exchangedCodes: [] as string[],
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: async () => ({ data: { user: fake.user }, error: null }),
      exchangeCodeForSession: async (code: string) => {
        fake.exchangedCodes.push(code);
        return { data: {}, error: fake.exchangeError };
      },
    },
  })),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

const { proxy, config } = await import("@/proxy");
const { GET: callback } = await import("@/app/(auth)/auth/callback/route");

function supabaseEnv(dormSource: string | undefined) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", dormSource);
}

function location(response: Response): string | null {
  const value = response.headers.get("location");
  if (!value) return null;
  const url = new URL(value);
  return `${url.pathname}${url.search}`;
}

beforeEach(() => {
  fake.user = null;
  fake.exchangeError = null;
  fake.exchangedCodes = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("proxy.ts", () => {
  it("runs on /dorm and the request pages, so /rooms and /rooms/[id] stay public", () => {
    // TODO-75 adds /admin, /rooms/requests and /rooms/[id]/request.
    expect(config.matcher).toEqual([
      "/dorm",
      "/dorm/:path*",
      "/admin",
      "/admin/:path*",
      "/rooms/requests",
      "/rooms/:id/request",
    ]);
    expect(config.matcher).not.toContain("/rooms");
    expect(config.matcher).not.toContain("/rooms/:path*");
  });

  it("sends /dorm without a session to /login?next=/dorm", async () => {
    supabaseEnv("supabase");
    const response = await proxy(new NextRequest("http://localhost:3000/dorm"));
    expect(response.status).toBe(307);
    expect(location(response)).toBe("/login?next=%2Fdorm");
  });

  it("keeps the page and its query string in next", async () => {
    supabaseEnv("supabase");
    const response = await proxy(
      new NextRequest("http://localhost:3000/dorm/laundry?day=2026-12-05"),
    );
    expect(location(response)).toBe(
      `/login?next=${encodeURIComponent("/dorm/laundry?day=2026-12-05")}`,
    );
  });

  it("lets a signed-in user through", async () => {
    supabaseEnv("supabase");
    fake.user = { id: "11111111-1111-1111-1111-111111111111" };
    const response = await proxy(new NextRequest("http://localhost:3000/dorm"));
    expect(location(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("does nothing while the dorm pages run on the demo mocks", async () => {
    supabaseEnv("mock");
    const response = await proxy(new NextRequest("http://localhost:3000/dorm"));
    expect(location(response)).toBeNull();
  });

  it("does nothing when Supabase is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_DORM_DATA_SOURCE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const response = await proxy(new NextRequest("http://localhost:3000/dorm"));
    expect(location(response)).toBeNull();
  });
});

describe("GET /auth/callback", () => {
  it("exchanges the code and goes to next", async () => {
    supabaseEnv("supabase");
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?code=abc&next=/dorm/laundry"),
    );
    expect(fake.exchangedCodes).toEqual(["abc"]);
    expect(location(response)).toBe("/dorm/laundry");
  });

  it("goes to /dorm when next is missing", async () => {
    supabaseEnv("supabase");
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?code=abc"),
    );
    expect(location(response)).toBe("/dorm");
  });

  it("never sends the user to another site", async () => {
    supabaseEnv("supabase");
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?code=abc&next=//evil.com"),
    );
    expect(location(response)).toBe("/dorm");
  });

  it("sends an expired or used link back to the login form, keeping next", async () => {
    supabaseEnv("supabase");
    fake.exchangeError = { message: "invalid flow state" };
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?code=abc&next=/dorm/reports"),
    );
    expect(location(response)).toBe("/login?next=%2Fdorm%2Freports&error=link");
  });

  it("sends a link without a code back to the login form", async () => {
    supabaseEnv("supabase");
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?next=/dorm"),
    );
    expect(fake.exchangedCodes).toEqual([]);
    expect(location(response)).toBe("/login?next=%2Fdorm&error=link");
  });

  it("without Supabase configured, behaves as before (login form, no exchange)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const response = await callback(
      new NextRequest("http://localhost:3000/auth/callback?code=abc&next=/dorm"),
    );
    expect(fake.exchangedCodes).toEqual([]);
    expect(location(response)).toBe("/login?next=%2Fdorm&error=link");
  });
});
