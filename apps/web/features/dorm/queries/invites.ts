import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import {
  REDEEM_ERRORS,
  type CreateInviteError,
  type DormInvite,
  type LeaveDormError,
  type QueryResult,
  type RedeemError,
  type RevokeInviteError,
} from "../types";

// TODO-43: typed wrappers for dorm invite RPCs and leaving a dorm room.
// Each SQL function raises P0001 with a machine error code as its message; we map known
// codes into a QueryResult union so the UI can show the right Romanian/English message.

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

/**
 * Creates an invite code for a dorm room. When roomId is omitted, creates a code for the
 * caller's own active room (matching the frontend mock signature).
 */
export async function createInvite(
  roomId?: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<DormInvite, CreateInviteError>> {
  const args = roomId ? { p_dorm_room_id: roomId } : {};
  const { data, error } = await supabase.rpc("create_dorm_invite", args);
  if (error) {
    if (error.message === "not_member" || error.message === "room_full") {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "failed" };
  return {
    ok: true,
    data: {
      code: row.code,
      expiresAt: row.expires_at,
      maxUses: row.max_uses,
      uses: row.uses,
    },
  };
}

/** Redeems an invite code and joins its room. */
export async function redeemInvite(
  code: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ roomId: string }, RedeemError>> {
  const { data, error } = await supabase.rpc("redeem_dorm_invite", { p_code: code });
  if (error) {
    if (isOneOf(error.message, REDEEM_ERRORS)) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }
  if (!data) return { ok: false, error: "failed" };
  return { ok: true, data: { roomId: data } };
}

/** Revokes an invite code (allowed for the creator or the dorm_admin). */
export async function revokeInvite(
  code: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, RevokeInviteError>> {
  const { error } = await supabase.rpc("revoke_dorm_invite", { p_code: code });
  if (error) {
    if (error.message === "invalid_code" || error.message === "not_allowed") {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }
  return { ok: true, data: null };
}

/** Leaves the caller's active dorm room (and cancels future laundry bookings after TODO-44). */
export async function leaveDormRoom(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, LeaveDormError>> {
  const { error } = await supabase.rpc("leave_dorm_room");
  if (error) {
    if (error.message === "not_member") {
      return { ok: false, error: "not_member" };
    }
    return { ok: false, error: "failed" };
  }
  return { ok: true, data: null };
}
