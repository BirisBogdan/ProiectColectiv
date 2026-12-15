import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type { RoomRequest, RoomRequestStatus } from "../types";

// TODO-69: typed wrappers for student room request RPCs. Admin decision wrappers (TODO-70)
// go at the end of this file.

export const ROOM_REQUEST_ERRORS = [
  "not_signed_in",
  "not_student",
  "room_not_found",
  "invalid_reason",
  "invalid_attendees",
  "over_capacity",
  "invalid_time",
  "too_soon",
  "too_far",
  "too_long",
  "outside_hours",
  "room_has_class",
  "room_taken",
  "too_many_pending",
] as const;

export type RoomRequestError = (typeof ROOM_REQUEST_ERRORS)[number] | "failed";

export const CANCEL_ROOM_REQUEST_ERRORS = [
  "not_found",
  "invalid_status",
  "already_started",
] as const;

export type CancelRoomRequestError = (typeof CANCEL_ROOM_REQUEST_ERRORS)[number] | "failed";

export type RoomRequestResult<T, E extends string> =
  | { ok: true; data: T }
  | { ok: false; error: E };

export interface CreateRoomRequestInput {
  roomId: string;
  startsAt: string;
  endsAt: string;
  attendees: number;
  reason: string;
}

interface RoomRequestRow {
  id: string;
  room_id: string;
  room_code: string;
  building_name: string;
  faculty_id: string;
  starts_at: string;
  ends_at: string;
  attendees: number;
  reason: string;
  status: string;
  effective_status: string;
  decision_note: string | null;
  decided_at: string | null;
  student_seen_at: string | null;
  created_at: string;
}

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

function mapRoomRequest(row: RoomRequestRow): RoomRequest {
  return {
    id: row.id,
    roomId: row.room_id,
    roomCode: row.room_code,
    buildingName: row.building_name,
    facultyId: row.faculty_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    attendees: row.attendees,
    reason: row.reason,
    status: row.effective_status as RoomRequestStatus,
    decisionNote: row.decision_note ?? null,
    decidedAt: row.decided_at ?? null,
    studentSeenAt: row.student_seen_at ?? null,
    createdAt: row.created_at,
  };
}

/** Submits a new room request for the signed-in student. */
export async function createRoomRequest(
  input: CreateRoomRequestInput,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<RoomRequestResult<RoomRequest, RoomRequestError>> {
  const { data, error } = await supabase.rpc("create_room_request", {
    p_room_id: input.roomId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_attendees: input.attendees,
    p_reason: input.reason,
  });

  if (error) {
    if (error.code === "P0001" && isOneOf(error.message, ROOM_REQUEST_ERRORS)) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "failed" };
  return { ok: true, data: mapRoomRequest(row) };
}

/** Cancels one of the caller's own pending or approved requests before startsAt. */
export async function cancelMyRoomRequest(
  id: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<RoomRequestResult<null, CancelRoomRequestError>> {
  const { error } = await supabase.rpc("cancel_my_room_request", { p_id: id });
  if (error) {
    if (error.code === "P0001" && isOneOf(error.message, CANCEL_ROOM_REQUEST_ERRORS)) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }
  return { ok: true, data: null };
}

/** Lists the signed-in student's room requests, newest first. */
export async function getMyRoomRequests(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<RoomRequest[]> {
  const { data, error } = await supabase.rpc("my_room_requests");
  if (error) throw new Error(`getMyRoomRequests: ${error.message}`);
  return (data ?? []).map(mapRoomRequest);
}

/** Marks the signed-in student's admin-decided room requests as seen. */
export async function markMyRoomRequestsSeen(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<void> {
  const { error } = await supabase.rpc("mark_my_room_requests_seen");
  if (error) throw new Error(`markMyRoomRequestsSeen: ${error.message}`);
}
