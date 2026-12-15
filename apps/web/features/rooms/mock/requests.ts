// Mock of features/rooms/queries/requests.ts (TODO-69), for TODO-73..75 until it exists:
// the same function names and results, and the rules of create_room_request, so the pages
// behave as they will on Supabase. State in localStorage, like the dorm mocks.
// The types move to features/rooms/types.ts with TODO-69; this file goes away with it.

import { getSession } from "@/features/dorm/backend";
import { isStudentEmail } from "@/features/dorm/lib/auth";
import { bucharestDate, bucharestTime } from "@/features/dorm/lib/time";
import { rooms } from "../data/rooms";
import { scheduleEntries } from "../data/schedule";
import { entriesToday } from "../server/calendar";

export type QueryResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

// ---- Types (TODO-69 puts them in features/rooms/types.ts) ----

/** `expired` is not stored: a `pending` request whose start has passed, computed when read. */
export type RoomRequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "expired";

/** A row of my_room_requests(). */
export interface RoomRequest {
  id: string;
  roomId: string;
  roomCode: string;
  startsAt: string;
  endsAt: string;
  attendees: number;
  reason: string;
  status: RoomRequestStatus;
  /** The admin's note: always there on `rejected`, and on `cancelled` by the admin. */
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface NewRoomRequest {
  roomId: string;
  /** ISO 8601 instants. */
  startsAt: string;
  endsAt: string;
  attendees: number;
  reason: string;
}

/** The refusals of create_room_request (TODO-69), one key each, so the form can explain them. */
export const ROOM_REQUEST_ERRORS = [
  "not_signed_in",
  "not_student",
  "invalid",
  "too_soon",
  "too_far",
  "too_long",
  "outside_hours",
  "over_capacity",
  "room_has_class",
  "room_taken",
  "too_many_pending",
  "failed",
] as const;
export type RoomRequestError = (typeof ROOM_REQUEST_ERRORS)[number];

export type CancelRoomRequestError = "not_found" | "not_allowed" | "failed";

// ---- The rules: "demo, de confirmat cu decanatul" (TODO.md, etapa a 7-a) ----

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** At least 24 hours before the start. */
export const MIN_NOTICE_MS = DAY_MS;
/** At most 30 days ahead. */
export const MAX_AHEAD_MS = 30 * DAY_MS;
/** At most 4 hours long. */
export const MAX_DURATION_MS = 4 * HOUR_MS;
/** Between 08:00 and 22:00, Romanian time. */
export const OPENS_AT = "08:00";
export const CLOSES_AT = "22:00";
/** At most 3 requests waiting for an answer, per student. */
export const MAX_PENDING = 3;
/** The reason: 20 to 500 characters, like the room_requests.reason check. */
export const REASON_MIN = 20;
export const REASON_MAX = 500;

// ---- Demo state ----

interface DemoRoomRequest {
  id: string;
  email: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  attendees: number;
  reason: string;
  status: Exclude<RoomRequestStatus, "expired">;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const STATE_KEY = "ubb.demo.roomRequests";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // storage blocked
  }
}

let memoryState: DemoRoomRequest[] | null = null;

function readState(): DemoRoomRequest[] {
  const raw = storage()?.getItem(STATE_KEY);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as DemoRoomRequest[];
    } catch {
      // Broken demo state: start again.
    }
  }
  return memoryState ?? [];
}

function writeState(state: DemoRoomRequest[]): void {
  memoryState = state;
  storage()?.setItem(STATE_KEY, JSON.stringify(state));
}

/** Clears the demo requests (tests, and anyone who wants the demo from scratch). */
export function resetRoomRequestsDemo(): void {
  memoryState = null;
  storage()?.removeItem(STATE_KEY);
}

/**
 * Demo only, until TODO-70 gives the admin a page: puts a request in another status, so the
 * other screens and the `room_taken` rule can be tried.
 */
export function setDemoRoomRequestStatus(
  id: string,
  status: "approved" | "rejected" | "cancelled",
  note: string | null = null,
  now: Date = new Date(),
): void {
  writeState(
    readState().map((row) =>
      row.id === id ? { ...row, status, decisionNote: note, decidedAt: now.toISOString() } : row,
    ),
  );
}

function latency(ms = 200): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function newId(): string {
  return `request-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function effectiveStatus(row: DemoRoomRequest, now: Date): RoomRequestStatus {
  return row.status === "pending" && new Date(row.startsAt).getTime() <= now.getTime()
    ? "expired"
    : row.status;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

// ---- The checks of create_room_request, in its order ----

/**
 * Why this request would be refused, or null if it may be sent. `email` is the signed-in
 * user's. Exported for the tests; the form only calls createRoomRequest.
 */
export function checkRoomRequest(
  input: NewRoomRequest,
  email: string,
  existing: readonly DemoRoomRequest[],
  now: Date,
): Exclude<RoomRequestError, "not_signed_in" | "failed"> | null {
  if (!isStudentEmail(email)) return "not_student";

  const room = rooms.find((candidate) => candidate.id === input.roomId);
  const start = new Date(input.startsAt).getTime();
  const end = new Date(input.endsAt).getTime();
  const reason = input.reason.trim();
  if (
    !room ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    !Number.isInteger(input.attendees) ||
    input.attendees < 1 ||
    reason.length < REASON_MIN ||
    reason.length > REASON_MAX
  ) {
    return "invalid";
  }

  if (start - now.getTime() < MIN_NOTICE_MS) return "too_soon";
  if (start - now.getTime() > MAX_AHEAD_MS) return "too_far";
  if (end - start > MAX_DURATION_MS) return "too_long";

  // Same day in Bucharest, from 08:00, ending by 22:00 at the latest.
  const startDate = new Date(start);
  const endDate = new Date(end);
  const startTime = bucharestTime(startDate);
  const endTime = bucharestTime(endDate);
  if (
    bucharestDate(startDate) !== bucharestDate(endDate) ||
    startTime < OPENS_AT ||
    endTime > CLOSES_AT
  ) {
    return "outside_hours";
  }

  // An unchecked capacity (null, TODO-28) is never guessed: no limit until it is known.
  if (room.capacity !== null && input.attendees > room.capacity) return "over_capacity";

  // A class on that day (with its odd/even weeks), in the demo timetable.
  const classes = entriesToday(room.id, scheduleEntries, startDate);
  if (classes.some((entry) => entry.start < endTime && startTime < entry.end)) {
    return "room_has_class";
  }

  if (
    existing.some(
      (row) =>
        row.roomId === room.id &&
        row.status === "approved" &&
        overlaps(start, end, new Date(row.startsAt).getTime(), new Date(row.endsAt).getTime()),
    )
  ) {
    return "room_taken";
  }

  const pending = existing.filter(
    (row) => row.email === email && effectiveStatus(row, now) === "pending",
  ).length;
  if (pending >= MAX_PENDING) return "too_many_pending";

  return null;
}

function toRoomRequest(row: DemoRoomRequest, now: Date): RoomRequest {
  return {
    id: row.id,
    roomId: row.roomId,
    roomCode: rooms.find((room) => room.id === row.roomId)?.code ?? row.roomId,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    attendees: row.attendees,
    reason: row.reason,
    status: effectiveStatus(row, now),
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
  };
}

// ---- The functions of features/rooms/queries/requests.ts ----

/** Sends a request; until the admin approves it the room is not reserved. */
export async function createRoomRequest(
  input: NewRoomRequest,
  now: Date = new Date(),
): Promise<QueryResult<RoomRequest, RoomRequestError>> {
  await latency();
  const session = getSession();
  if (!session) return { ok: false, error: "not_signed_in" };

  const state = readState();
  const refused = checkRoomRequest(input, session.email, state, now);
  if (refused) return { ok: false, error: refused };

  const row: DemoRoomRequest = {
    id: newId(),
    email: session.email,
    roomId: input.roomId,
    startsAt: new Date(input.startsAt).toISOString(),
    endsAt: new Date(input.endsAt).toISOString(),
    attendees: input.attendees,
    reason: input.reason.trim(),
    status: "pending",
    decisionNote: null,
    decidedAt: null,
    createdAt: now.toISOString(),
  };
  writeState([...state, row]);
  return { ok: true, data: toRoomRequest(row, now) };
}

/** Only the author, only while `pending` or `approved`, only before the start. */
export async function cancelMyRoomRequest(
  id: string,
  now: Date = new Date(),
): Promise<QueryResult<null, CancelRoomRequestError>> {
  await latency();
  const session = getSession();
  const state = readState();
  const row = state.find((candidate) => candidate.id === id);
  if (!session || !row || row.email !== session.email) return { ok: false, error: "not_found" };
  const status = effectiveStatus(row, now);
  if ((status !== "pending" && status !== "approved") || new Date(row.startsAt) <= now) {
    return { ok: false, error: "not_allowed" };
  }
  writeState(
    state.map((candidate) =>
      candidate.id === id ? { ...candidate, status: "cancelled" as const } : candidate,
    ),
  );
  return { ok: true, data: null };
}

/** My requests, the newest first, with `expired` computed. Empty when signed out. */
export async function getMyRoomRequests(now: Date = new Date()): Promise<RoomRequest[]> {
  await latency();
  const session = getSession();
  if (!session) return [];
  return readState()
    .filter((row) => row.email === session.email)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((row) => toRoomRequest(row, now));
}

/** For the badge of TODO-74; the demo keeps no "seen" time, so it only waits like the others. */
export async function markMyRoomRequestsSeen(): Promise<void> {
  await latency();
}
