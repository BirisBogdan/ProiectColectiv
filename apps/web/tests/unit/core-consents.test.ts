import { describe, expect, it } from "vitest";
import {
  acceptConsent,
  getConsentStatus,
  isConsentRequired,
} from "@/features/core/queries/consents";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-61: the consent wrappers against a fake Supabase client (no network). Who may read and
// write consents, and the consent_required rule, are covered by supabase/tests/consents.test.sql.

type Answer = { data: unknown; error: { code?: string; message: string } | null };

function fakeClient(
  answer: (name: string) => Answer,
  sub: string | null = "user-1",
): { client: SessionBrowserSupabase; calls: string[] } {
  const calls: string[] = [];
  const client = {
    auth: { getClaims: async () => ({ data: sub ? { claims: { sub } } : null, error: null }) },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc ${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      return answer(name);
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

const ok = (data: unknown): Answer => ({ data, error: null });
const raised = (message: string): Answer => ({ data: null, error: { code: "P0001", message } });

describe("consent queries", () => {
  it("getConsentStatus: not accepted yet", async () => {
    const { client, calls } = fakeClient(() =>
      ok([{ current_version: "2026-12", accepted_at: null }]),
    );
    expect(await getConsentStatus(client)).toEqual({
      currentVersion: "2026-12",
      acceptedAt: null,
      accepted: false,
    });
    expect(calls).toEqual(["rpc my_consent_status"]);
  });

  it("getConsentStatus: accepted", async () => {
    const at = "2026-12-13T13:00:00+00:00";
    const { client } = fakeClient(() => ok([{ current_version: "2026-12", accepted_at: at }]));
    expect(await getConsentStatus(client)).toEqual({
      currentVersion: "2026-12",
      acceptedAt: at,
      accepted: true,
    });
  });

  it("getConsentStatus: null when nobody is signed in, without asking the database", async () => {
    const { client, calls } = fakeClient(() => ok([]), null);
    expect(await getConsentStatus(client)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("getConsentStatus throws when the database fails", async () => {
    const { client } = fakeClient(() => ({ data: null, error: { message: "boom" } }));
    await expect(getConsentStatus(client)).rejects.toThrow("getConsentStatus: boom");
  });

  it("acceptConsent sends the version and returns when it was accepted", async () => {
    const at = "2026-12-13T13:00:00+00:00";
    const { client, calls } = fakeClient(() => ok(at));
    expect(await acceptConsent("2026-12", client)).toEqual({ ok: true, data: { acceptedAt: at } });
    expect(calls).toEqual(['rpc accept_consent {"p_version":"2026-12"}']);
  });

  it("acceptConsent turns the database errors into typed ones", async () => {
    for (const key of ["not_signed_in", "invalid_version"] as const) {
      const { client } = fakeClient(() => raised(key));
      expect(await acceptConsent("2026-12", client)).toEqual({ ok: false, error: key });
    }
    const { client } = fakeClient(() => raised("something_else"));
    expect(await acceptConsent("2026-12", client)).toEqual({ ok: false, error: "failed" });
  });

  it("isConsentRequired recognises the error of the dorm functions", () => {
    expect(isConsentRequired({ code: "P0001", message: "consent_required" })).toBe(true);
    expect(isConsentRequired({ code: "P0001", message: "not_member" })).toBe(false);
    expect(isConsentRequired(null)).toBe(false);
  });
});
