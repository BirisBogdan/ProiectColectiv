import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  CreateInviteError as MockCreateInviteError,
  DormInvite as MockDormInvite,
  RedeemError as MockRedeemError,
} from "@/features/dorm/mock/types";
import {
  createInvite,
  leaveDormRoom,
  redeemInvite,
  revokeInvite,
} from "@/features/dorm/queries/invites";
import {
  REDEEM_ERRORS,
  type CreateInviteError,
  type DormInvite,
  type RedeemError,
} from "@/features/dorm/types";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-43: invite query wrappers against a fake Supabase client (no network).
// The real SQL rules and RLS are covered by supabase/tests/dorm_invites.test.sql.

type RpcAnswer = { data: unknown; error: { message: string } | null };

function fakeRpc(answer: RpcAnswer): { client: SessionBrowserSupabase; calls: string[] } {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string, args?: Record<string, unknown>) => {
      calls.push(`${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      return answer;
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

describe("dorm invite queries (TODO-43)", () => {
  it("keeps the same types as the frontend mock", () => {
    expectTypeOf<DormInvite>().toEqualTypeOf<MockDormInvite>();
    expectTypeOf<CreateInviteError>().toEqualTypeOf<MockCreateInviteError>();
    expectTypeOf<RedeemError>().toEqualTypeOf<MockRedeemError>();
  });

  it("createInvite maps the RPC row and passes p_dorm_room_id only when given", async () => {
    const row = {
      code: "ABCD2345",
      expires_at: "2026-12-11T10:00:00Z",
      max_uses: 2,
      uses: 0,
    };
    const { client, calls } = fakeRpc({ data: [row], error: null });

    expect(await createInvite(undefined, client)).toEqual({
      ok: true,
      data: { code: "ABCD2345", expiresAt: "2026-12-11T10:00:00Z", maxUses: 2, uses: 0 },
    });
    expect(calls).toEqual(["create_dorm_invite {}"]);

    const withRoom = fakeRpc({ data: [row], error: null });
    await createInvite("room-103", withRoom.client);
    expect(withRoom.calls).toEqual(['create_dorm_invite {"p_dorm_room_id":"room-103"}']);
  });

  it("createInvite maps known SQL errors and falls back to failed", async () => {
    expect(
      await createInvite(undefined, fakeRpc({ data: null, error: { message: "room_full" } }).client),
    ).toEqual({ ok: false, error: "room_full" });
    expect(
      await createInvite(
        undefined,
        fakeRpc({ data: null, error: { message: "not_member" } }).client,
      ),
    ).toEqual({ ok: false, error: "not_member" });
    expect(
      await createInvite(undefined, fakeRpc({ data: null, error: { message: "boom" } }).client),
    ).toEqual({ ok: false, error: "failed" });
  });

  it("redeemInvite returns roomId on success and maps every redeem error", async () => {
    const ok = fakeRpc({ data: "room-101", error: null });
    expect(await redeemInvite("DEMO2026", ok.client)).toEqual({
      ok: true,
      data: { roomId: "room-101" },
    });
    expect(ok.calls).toEqual(['redeem_dorm_invite {"p_code":"DEMO2026"}']);

    for (const code of REDEEM_ERRORS) {
      const { client } = fakeRpc({ data: null, error: { message: code } });
      expect(await redeemInvite("DEMO2026", client)).toEqual({ ok: false, error: code });
    }

    const unknown = fakeRpc({ data: null, error: { message: "unexpected" } });
    expect(await redeemInvite("DEMO2026", unknown.client)).toEqual({ ok: false, error: "failed" });
  });

  it("revokeInvite handles success and known errors", async () => {
    const ok = fakeRpc({ data: null, error: null });
    expect(await revokeInvite("DEMO2026", ok.client)).toEqual({ ok: true, data: null });
    expect(ok.calls).toEqual(['revoke_dorm_invite {"p_code":"DEMO2026"}']);

    expect(
      await revokeInvite("NOPE", fakeRpc({ data: null, error: { message: "invalid_code" } }).client),
    ).toEqual({ ok: false, error: "invalid_code" });
    expect(
      await revokeInvite("DEMO2026", fakeRpc({ data: null, error: { message: "not_allowed" } }).client),
    ).toEqual({ ok: false, error: "not_allowed" });
    expect(
      await revokeInvite("DEMO2026", fakeRpc({ data: null, error: { message: "boom" } }).client),
    ).toEqual({ ok: false, error: "failed" });
  });

  it("leaveDormRoom handles success, not_member and unexpected errors", async () => {
    expect(await leaveDormRoom(fakeRpc({ data: null, error: null }).client)).toEqual({
      ok: true,
      data: null,
    });
    expect(
      await leaveDormRoom(fakeRpc({ data: null, error: { message: "not_member" } }).client),
    ).toEqual({ ok: false, error: "not_member" });
    expect(
      await leaveDormRoom(fakeRpc({ data: null, error: { message: "boom" } }).client),
    ).toEqual({ ok: false, error: "failed" });
  });
});
