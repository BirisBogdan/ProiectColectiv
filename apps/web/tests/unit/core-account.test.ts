import { describe, expect, it } from "vitest";
import { deleteMyAccount } from "@/features/core/queries/account";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-62: the account deletion wrapper against a fake Supabase client (no network). What the
// database deletes or anonymises is covered by supabase/tests/delete_account.test.sql.

type Answer = { data: unknown; error: { code?: string; message: string } | null };

const ok = (data: unknown): Answer => ({ data, error: null });
const raised = (message: string): Answer => ({ data: null, error: { code: "P0001", message } });

function fakeClient(options: {
  rpc: Record<string, Answer>;
  remove?: Answer;
  sub?: string | null;
}): { client: SessionBrowserSupabase; calls: string[] } {
  const calls: string[] = [];
  const sub = options.sub === undefined ? "user-1" : options.sub;
  const client = {
    auth: {
      getClaims: async () => ({ data: sub ? { claims: { sub } } : null, error: null }),
      signOut: async (args: unknown) => {
        calls.push(`signOut ${JSON.stringify(args)}`);
        return { error: null };
      },
    },
    rpc: async (name: string) => {
      calls.push(`rpc ${name}`);
      const answer = options.rpc[name];
      if (!answer) throw new Error(`unexpected rpc ${name}`);
      return answer;
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          calls.push(`remove ${bucket} ${JSON.stringify(paths)}`);
          return options.remove ?? ok(paths.map((name) => ({ name })));
        },
      }),
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

const PHOTO = "dorm-1/report-1.jpg";

describe("deleteMyAccount", () => {
  it("removes the report photos, then deletes the account, then signs out locally", async () => {
    const { client, calls } = fakeClient({
      rpc: { my_report_photo_paths: ok([PHOTO]), delete_my_account: ok(null) },
    });
    expect(await deleteMyAccount(client)).toEqual({ ok: true, data: null });
    expect(calls).toEqual([
      "rpc my_report_photo_paths",
      `remove maintenance-photos ${JSON.stringify([PHOTO])}`,
      "rpc delete_my_account",
      'signOut {"scope":"local"}',
    ]);
  });

  it("skips Storage when there is no photo", async () => {
    const { client, calls } = fakeClient({
      rpc: { my_report_photo_paths: ok([]), delete_my_account: ok(null) },
    });
    expect(await deleteMyAccount(client)).toEqual({ ok: true, data: null });
    expect(calls.some((call) => call.startsWith("remove"))).toBe(false);
  });

  it("stops before deleting anything when a photo cannot be removed", async () => {
    const { client, calls } = fakeClient({
      rpc: { my_report_photo_paths: ok([PHOTO]), delete_my_account: ok(null) },
      remove: { data: null, error: { message: "storage down" } },
    });
    expect(await deleteMyAccount(client)).toEqual({ ok: false, error: "photos_remaining" });
    expect(calls).not.toContain("rpc delete_my_account");
  });

  it("does nothing when nobody is signed in", async () => {
    const { client, calls } = fakeClient({ rpc: {}, sub: null });
    expect(await deleteMyAccount(client)).toEqual({ ok: false, error: "not_signed_in" });
    expect(calls).toEqual([]);
  });

  it("turns the database errors into typed ones, and keeps the session on failure", async () => {
    for (const key of ["not_signed_in", "photos_remaining"] as const) {
      const { client, calls } = fakeClient({
        rpc: { my_report_photo_paths: ok([]), delete_my_account: raised(key) },
      });
      expect(await deleteMyAccount(client)).toEqual({ ok: false, error: key });
      expect(calls.some((call) => call.startsWith("signOut"))).toBe(false);
    }
    const { client } = fakeClient({
      rpc: { my_report_photo_paths: ok([]), delete_my_account: raised("something_else") },
    });
    expect(await deleteMyAccount(client)).toEqual({ ok: false, error: "failed" });
  });

  it("fails when the photo list cannot be read", async () => {
    const { client } = fakeClient({
      rpc: { my_report_photo_paths: { data: null, error: { message: "boom" } } },
    });
    expect(await deleteMyAccount(client)).toEqual({ ok: false, error: "failed" });
  });
});
