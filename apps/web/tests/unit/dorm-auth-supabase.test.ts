import { afterEach, describe, expect, it, vi } from "vitest";
import {
  sendCode,
  sendErrorKey,
  sessionFromUser,
  verifyCode,
  verifyErrorKey,
} from "@/features/dorm/queries/auth";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-51: the pages' Supabase sign-in against a fake client (no network). The domain rule
// itself is the before-user-created hook, covered by supabase/tests.

type AuthAnswer = { data?: unknown; error: { code?: string; status?: number } | null };

function fakeClient(answers: { otp?: AuthAnswer; verify?: AuthAnswer }) {
  const calls: Array<[string, unknown]> = [];
  const client = {
    auth: {
      signInWithOtp: async (args: unknown) => {
        calls.push(["signInWithOtp", args]);
        return answers.otp ?? { data: {}, error: null };
      },
      verifyOtp: async (args: unknown) => {
        calls.push(["verifyOtp", args]);
        return answers.verify ?? { data: { user: null }, error: null };
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

afterEach(() => vi.unstubAllGlobals());

describe("sessionFromUser", () => {
  it("lowercases the email and uses the part before @ as the default name", () => {
    expect(sessionFromUser({ email: "Ion.Pop@Stud.UbbCluj.ro" } as never)).toEqual({
      email: "ion.pop@stud.ubbcluj.ro",
      displayName: "ion.pop",
    });
  });

  it("prefers the profile name and is null without a user", () => {
    expect(sessionFromUser({ email: "a@stud.ubbcluj.ro" } as never, "Ana")?.displayName).toBe(
      "Ana",
    );
    expect(sessionFromUser(null)).toBeNull();
  });
});

describe("error keys", () => {
  it("maps an expired or wrong code to invalid_code", () => {
    expect(verifyErrorKey({ code: "otp_expired", status: 403 })).toBe("invalid_code");
    expect(verifyErrorKey({ status: 401 })).toBe("invalid_code");
    expect(verifyErrorKey({ status: 500 })).toBe("failed");
  });

  it("maps the hook's 403 to not_student_email", () => {
    expect(sendErrorKey({ status: 403 })).toBe("not_student_email");
    expect(sendErrorKey({ status: 429, code: "over_email_send_rate_limit" })).toBe("failed");
  });
});

describe("sendCode", () => {
  it("refuses another domain without calling Supabase", async () => {
    const { client, calls } = fakeClient({});
    expect(await sendCode("x@gmail.com", "/dorm", client)).toEqual({
      ok: false,
      error: "not_student_email",
    });
    expect(calls).toEqual([]);
  });

  it("sends the magic link to /auth/callback with next", async () => {
    vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
    const { client, calls } = fakeClient({});
    expect(await sendCode(" ION@stud.ubbcluj.ro ", "/dorm/laundry", client)).toEqual({
      ok: true,
      data: null,
    });
    expect(calls).toEqual([
      [
        "signInWithOtp",
        {
          email: "ion@stud.ubbcluj.ro",
          options: {
            shouldCreateUser: true,
            emailRedirectTo: "http://localhost:3000/auth/callback?next=%2Fdorm%2Flaundry",
          },
        },
      ],
    ]);
  });
});

describe("verifyCode", () => {
  it("returns the session on a right code", async () => {
    const { client, calls } = fakeClient({
      verify: { data: { user: { id: "u1", email: "ion@stud.ubbcluj.ro" } }, error: null },
    });
    expect(await verifyCode("ion@stud.ubbcluj.ro", "123456", client)).toEqual({
      ok: true,
      data: { email: "ion@stud.ubbcluj.ro", displayName: "ion" },
    });
    expect(calls[0]).toEqual([
      "verifyOtp",
      { email: "ion@stud.ubbcluj.ro", token: "123456", type: "email" },
    ]);
  });

  it("maps a wrong code and skips a malformed one", async () => {
    const { client, calls } = fakeClient({
      verify: { error: { code: "otp_expired", status: 403 } },
    });
    expect(await verifyCode("ion@stud.ubbcluj.ro", "000000", client)).toEqual({
      ok: false,
      error: "invalid_code",
    });
    expect(await verifyCode("ion@stud.ubbcluj.ro", "12", client)).toEqual({
      ok: false,
      error: "invalid_code",
    });
    expect(calls).toHaveLength(1);
  });
});
