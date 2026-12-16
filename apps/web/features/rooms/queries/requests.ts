import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type { RoomRequest, RoomRequestStatus } from "../types";

// Typed wrappers for the room request RPCs: the student's (TODO-69), then the faculty admin's
// decisions (TODO-70) at the end of this file.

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

// ---- Faculty admin (TODO-70, migration room_request_decisions) ----

/** Reject and cancel need a note of at least 5 characters (required_decision_note). */
export const DECISION_NOTE_MIN = 5;
/** The room_requests_decision_note_length check. */
export const DECISION_NOTE_MAX = 500;

export const DECIDE_ROOM_REQUEST_ERRORS = [
  "not_signed_in",
  "not_faculty_admin",
  "not_found",
  "not_pending",
  "not_approved",
  "started",
  "note_required",
  "room_has_class",
  "room_taken",
] as const;

export type DecideRoomRequestError = (typeof DECIDE_ROOM_REQUEST_ERRORS)[number] | "failed";

/** A row of admin_room_requests(): the request plus what helps the admin decide. */
export interface AdminRoomRequest extends Omit<RoomRequest, "studentSeenAt"> {
  buildingId: string;
  /** null = not checked yet (TODO-28): no "over capacity" warning then. */
  capacity: number | null;
  /** profiles.display_name, never the email. */
  studentName: string;
  /** Other `pending` requests on the same room that overlap this one. */
  overlappingPending: number;
  /** The room's timetable is not known on that day (holidays, exams): CLAUDE.md §6. */
  scheduleUnknown: boolean;
}

export interface AdminRoomRequestFilter {
  /** Only this status (`expired` included); null = all. */
  status?: RoomRequestStatus | null;
  /** Instants: requests that start at or after `from` and before `to`. */
  from?: string | null;
  to?: string | null;
}

export type DecideRoomRequestResult = RoomRequestResult<
  { autoRejected: number },
  DecideRoomRequestError
>;

function decisionResult(
  error: { code?: string; message: string } | null,
  autoRejected: number,
): DecideRoomRequestResult {
  if (!error) return { ok: true, data: { autoRejected } };
  if (error.code === "P0001" && isOneOf(error.message, DECIDE_ROOM_REQUEST_ERRORS)) {
    return { ok: false, error: error.message };
  }
  return { ok: false, error: "failed" };
}

/**
 * The requests for the rooms of the caller's faculties, `pending` first, then the nearest in
 * time. Null for someone who is not a faculty admin (or is signed out).
 */
export async function getAdminRoomRequests(
  filter: AdminRoomRequestFilter = {},
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<AdminRoomRequest[] | null> {
  const { data, error } = await supabase.rpc("admin_room_requests", {
    ...(filter.status ? { p_status: filter.status } : {}),
    ...(filter.from ? { p_from: filter.from } : {}),
    ...(filter.to ? { p_to: filter.to } : {}),
  });
  if (error) {
    if (
      error.code === "P0001" &&
      (error.message === "not_faculty_admin" || error.message === "not_signed_in")
    ) {
      return null;
    }
    throw new Error(`getAdminRoomRequests: ${error.message}`);
  }
  return (data ?? []).map((row) => ({
    id: row.id,
    roomId: row.room_id,
    roomCode: row.room_code,
    capacity: row.capacity ?? null,
    buildingId: row.building_id,
    buildingName: row.building_name,
    facultyId: row.faculty_id,
    studentName: row.student_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    attendees: row.attendees,
    reason: row.reason,
    status: row.effective_status as RoomRequestStatus,
    decisionNote: row.decision_note ?? null,
    decidedAt: row.decided_at ?? null,
    createdAt: row.created_at,
    overlappingPending: row.overlapping_pending,
    scheduleUnknown: row.schedule_unknown,
  }));
}

/**
 * Approves a `pending` request before its start. The other `pending` requests that overlap it on
 * the same room become `rejected`; `autoRejected` says how many.
 */
export async function approveRoomRequest(
  id: string,
  note: string | null = null,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<DecideRoomRequestResult> {
  const { data, error } = await supabase.rpc("approve_room_request", {
    p_id: id,
    ...(note === null ? {} : { p_note: note }),
  });
  return decisionResult(error, data ?? 0);
}

/** Rejects a `pending` request; the note is required, so the student knows why. */
export async function rejectRoomRequest(
  id: string,
  note: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<DecideRoomRequestResult> {
  const { error } = await supabase.rpc("reject_room_request", { p_id: id, p_note: note });
  return decisionResult(error, 0);
}

/** Takes back an approval (the room is needed elsewhere); the note is required. */
export async function cancelApprovedRoomRequest(
  id: string,
  note: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<DecideRoomRequestResult> {
  const { error } = await supabase.rpc("cancel_approved_room_request", {
    p_id: id,
    p_note: note,
  });
  return decisionResult(error, 0);
}
