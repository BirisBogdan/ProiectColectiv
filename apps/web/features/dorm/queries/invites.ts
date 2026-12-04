import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import {
  REDEEM_ERRORS,
  type CreateInviteError,
  type DormInvite,
  type QueryResult,
  type RedeemError,
  type RevokeInviteError,
} from "../types";
import { dormError, knownOrThrow } from "./errors";

// TODO-43: invite codes, the only way into a dorm room. The rules live in the SQL functions
// (migration dorm_invites); these wrappers only type their results. Same names and results as
// the mocks in ../mock/invites.ts and ../mock/dorm.ts, so features/dorm/backend.ts can switch.

/**
 * A code for a room: `dormRoomId` (a dorm_admin, for any room of their dorm), or the caller's
 * own room when omitted. maxUses = the free places in the room now.
 */
export async function createInvite(
  dormRoomId: string | null = null,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<DormInvite, CreateInviteError>> {
  const { data, error } = await supabase.rpc(
    "create_dorm_invite",
    dormRoomId ? { p_dorm_room_id: dormRoomId } : {},
  );
  if (error) return { ok: false, error: dormError(error, ["not_member", "room_full"] as const) };
  const row = data?.[0];
  if (!row) return { ok: false, error: "failed" };
  return {
    ok: true,
    data: { code: row.code, expiresAt: row.expires_at, maxUses: row.max_uses, uses: row.uses },
  };
}

/** Joins the room of a code. Spaces and lower case are fine ("  demo2026 "). */
export async function redeemInvite(
  code: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ roomId: string }, RedeemError>> {
  const { data, error } = await supabase.rpc("redeem_dorm_invite", { p_code: code });
  if (error) return { ok: false, error: dormError(error, REDEEM_ERRORS) };
  return { ok: true, data: { roomId: data } };
}

/** Stops a code from working: its creator or the dorm_admin. */
export async function revokeInvite(
  code: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, RevokeInviteError>> {
  const { error } = await supabase.rpc("revoke_dorm_invite", { p_code: code });
  if (error) {
    return { ok: false, error: dormError(error, ["invalid_code", "not_allowed"] as const) };
  }
  return { ok: true, data: null };
}

/**
 * Leaves the room: the membership ends, the codes the caller made for it stop working, and
 * their future laundry bookings are cancelled. Throws on anything but not_member, like the
 * mock's callers expect (they catch).
 */
export async function leaveDormRoom(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, "not_member">> {
  const { error } = await supabase.rpc("leave_dorm_room");
  if (error) {
    return { ok: false, error: knownOrThrow(error, ["not_member"] as const, "leaveDormRoom") };
  }
  return { ok: true, data: null };
}
