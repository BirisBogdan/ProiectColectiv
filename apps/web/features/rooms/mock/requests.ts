// Mock of features/rooms/queries/requests.ts (TODO-69 for the student, TODO-70 for the admin, at
// the end of the file) and of my_admin_faculties() (TODO-68), for TODO-73..75 until they exist:
// the same function names and results, and the rules of create_room_request, so the pages
// behave as they will on Supabase. State in localStorage, like the dorm mocks.
// The types move to features/rooms/types.ts with TODO-69; this file goes away with it.

import { getSession } from "@/features/dorm/backend";
import { DEMO_STAFF_ALLOWLIST, isStudentEmail } from "@/features/dorm/lib/auth";
import { addDays, bucharestDate, bucharestTime, bucharestToUtc } from "@/features/dorm/lib/time";
import { buildings } from "../data/buildings";
import { rooms } from "../data/rooms";
import { scheduleEntries } from "../data/schedule";
import { entriesToday, teachingWeek } from "../server/calendar";

export type QueryResult<T, E extends string> = { ok: true; data: T } | { ok: false; error: E };

// ---- Types (TODO-69 puts them in features/rooms/types.ts) ----

/** `expired` is not stored: a `pending` request whose start has passed, computed when read. */
export type RoomRequestStatus = "pending" | "approved" | "rejected" | "cancelled" | "expired";

/** A row of my_room_requests(). */
export interface RoomRequest {
  id: string;
  roomId: string;
  roomCode: string;
  /** Added by TODO-74, as in features/rooms/types.ts. */
  buildingName: string;
  facultyId: string;
  startsAt: string;
  endsAt: string;
  attendees: number;
  reason: string;
  status: RoomRequestStatus;
  /** The admin's note: always there on `rejected`, and on `cancelled` by the admin. */
  decisionNote: string | null;
  decidedAt: string | null;
  /** When the student opened "Cererile mele" after the decision (TODO-74's badge). */
  studentSeenAt: string | null;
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
  /** The admin who decided (TODO-70's decided_by); absent on rows from before TODO-75. */
  decidedBy?: string | null;
  /** Absent on rows from before TODO-74: not seen yet. */
  studentSeenAt?: string | null;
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
      row.id === id
        ? { ...row, status, decisionNote: note, decidedAt: now.toISOString(), studentSeenAt: null }
        : row,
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
  const busy = classes.find((entry) => entry.start < endTime && startTime < entry.end);
  if (busy) return busy.kind === "approved_request" ? "room_taken" : "room_has_class";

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
  const room = rooms.find((candidate) => candidate.id === row.roomId);
  const building = buildings.find((candidate) => candidate.id === room?.buildingId);
  return {
    id: row.id,
    roomId: row.roomId,
    roomCode: room?.code ?? row.roomId,
    buildingName: building?.name ?? "",
    facultyId: building?.faculty ?? "",
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    attendees: row.attendees,
    reason: row.reason,
    status: effectiveStatus(row, now),
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt,
    studentSeenAt: row.studentSeenAt ?? null,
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

/** mark_my_room_requests_seen(): my decided requests count as seen from now on (TODO-74). */
export async function markMyRoomRequestsSeen(now: Date = new Date()): Promise<void> {
  await latency();
  const session = getSession();
  if (!session) return;
  writeState(
    readState().map((row) =>
      row.email === session.email && row.decidedAt !== null && !row.studentSeenAt
        ? { ...row, studentSeenAt: now.toISOString() }
        : row,
    ),
  );
}

// ---- Faculty admin: my_admin_faculties() of TODO-68 and the functions of TODO-70 ----

/**
 * The faculties this account is admin of; [] for a student. The demo list is the seed of
 * TODO-68 (secretariat.demo@ubbcluj.ro) plus, so the admin page can be shown on today's
 * Supabase sign-in (students only, until the hook of TODO-68), any account whose name starts
 * with "secretariat", e.g. secretariat@stud.ubbcluj.ro. All are admins of FMI.
 */
export function demoAdminFacultiesOf(email: string | null | undefined): string[] {
  const value = email?.trim().toLowerCase();
  if (!value) return [];
  if (DEMO_STAFF_ALLOWLIST.includes(value) || value.startsWith("secretariat")) return ["FMI"];
  return [];
}

/** my_admin_faculties() (TODO-68): the faculties the signed-in user is admin of. */
export async function getMyAdminFaculties(): Promise<string[]> {
  await latency(50);
  return demoAdminFacultiesOf(getSession()?.email);
}

/** A row of admin_room_requests() (TODO-70). */
export interface AdminRoomRequest extends Omit<RoomRequest, "studentSeenAt"> {
  buildingId: string;
  buildingName: string;
  facultyId: string;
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

export type DecideRoomRequestError =
  | "not_signed_in"
  | "not_faculty_admin"
  | "not_found"
  | "not_pending"
  | "not_approved"
  | "started"
  | "note_required"
  | "room_has_class"
  | "room_taken"
  | "failed";

/** The note of the requests rejected because another one got the room (TODO-70). */
export const AUTO_REJECT_NOTE = "Sala a fost aprobată pentru o altă cerere în acest interval.";
/** reject and cancel_approved need a note of at least 5 characters (TODO-70). */
export const DECISION_NOTE_MIN = 5;
export const DECISION_NOTE_MAX = 500;

function facultyOfRoom(roomId: string): string | null {
  const room = rooms.find((candidate) => candidate.id === roomId);
  return buildings.find((building) => building.id === room?.buildingId)?.faculty ?? null;
}

function sameSlot(a: DemoRoomRequest, b: DemoRoomRequest): boolean {
  return (
    a.id !== b.id &&
    a.roomId === b.roomId &&
    overlaps(
      new Date(a.startsAt).getTime(),
      new Date(a.endsAt).getTime(),
      new Date(b.startsAt).getTime(),
      new Date(b.endsAt).getTime(),
    )
  );
}

function toAdminRoomRequest(
  row: DemoRoomRequest,
  state: readonly DemoRoomRequest[],
  now: Date,
): AdminRoomRequest {
  const room = rooms.find((candidate) => candidate.id === row.roomId);
  const building = buildings.find((candidate) => candidate.id === room?.buildingId);
  return {
    ...toRoomRequest(row, now),
    buildingId: building?.id ?? "",
    buildingName: building?.name ?? "",
    facultyId: building?.faculty ?? "",
    capacity: room?.capacity ?? null,
    studentName: row.email.split("@")[0],
    overlappingPending: state.filter(
      (other) => sameSlot(row, other) && effectiveStatus(other, now) === "pending",
    ).length,
    scheduleUnknown: teachingWeek(new Date(row.startsAt)) === null,
  };
}

/**
 * admin_room_requests(p_status, p_from, p_to): the requests for the rooms of my faculties,
 * `pending` first, then the nearest in time. Null for someone who is not a faculty admin.
 */
export async function getAdminRoomRequests(
  filter: AdminRoomRequestFilter = {},
  now: Date = new Date(),
): Promise<AdminRoomRequest[] | null> {
  await latency();
  const faculties = demoAdminFacultiesOf(getSession()?.email);
  if (faculties.length === 0) return null;
  const state = readState();
  const from = filter.from ? new Date(filter.from).getTime() : -Infinity;
  const to = filter.to ? new Date(filter.to).getTime() : Infinity;
  return state
    .filter((row) => faculties.includes(facultyOfRoom(row.roomId) ?? ""))
    .map((row) => toAdminRoomRequest(row, state, now))
    .filter((row) => !filter.status || row.status === filter.status)
    .filter((row) => {
      const start = new Date(row.startsAt).getTime();
      return start >= from && start < to;
    })
    .sort(
      (a, b) =>
        Number(b.status === "pending") - Number(a.status === "pending") ||
        a.startsAt.localeCompare(b.startsAt),
    );
}

type Decision = "approve" | "reject" | "cancel_approved";

async function decide(
  decision: Decision,
  id: string,
  note: string | null,
  now: Date,
): Promise<QueryResult<{ autoRejected: number }, DecideRoomRequestError>> {
  await latency();
  const email = getSession()?.email;
  if (!email) return { ok: false, error: "not_signed_in" };
  const faculties = demoAdminFacultiesOf(email);
  if (faculties.length === 0) return { ok: false, error: "not_faculty_admin" };

  const state = readState();
  const row = state.find((candidate) => candidate.id === id);
  if (!row) return { ok: false, error: "not_found" };
  if (!faculties.includes(facultyOfRoom(row.roomId) ?? "")) {
    return { ok: false, error: "not_faculty_admin" };
  }

  const text = note?.trim() ? note.trim().slice(0, DECISION_NOTE_MAX) : null;
  if (decision !== "approve" && (text?.length ?? 0) < DECISION_NOTE_MIN) {
    return { ok: false, error: "note_required" };
  }

  const status = effectiveStatus(row, now);
  if (decision === "cancel_approved") {
    if (status !== "approved") return { ok: false, error: "not_approved" };
  } else {
    if (status === "expired") return { ok: false, error: "started" };
    if (status !== "pending") return { ok: false, error: "not_pending" };
  }

  const decided = {
    decisionNote: text,
    decidedAt: now.toISOString(),
    decidedBy: email,
    // A new decision is news for the student again (TODO-74's badge).
    studentSeenAt: null,
  };
  if (decision !== "approve") {
    const next = decision === "reject" ? ("rejected" as const) : ("cancelled" as const);
    writeState(state.map((c) => (c.id === id ? { ...c, ...decided, status: next } : c)));
    return { ok: true, data: { autoRejected: 0 } };
  }

  // The timetable may have changed since the request was sent (an import): check it again.
  const start = new Date(row.startsAt);
  const startTime = bucharestTime(start);
  const endTime = bucharestTime(row.endsAt);
  if (
    entriesToday(row.roomId, scheduleEntries, start).some(
      (entry) => entry.start < endTime && startTime < entry.end,
    )
  ) {
    return { ok: false, error: "room_has_class" };
  }
  if (state.some((other) => sameSlot(row, other) && other.status === "approved")) {
    return { ok: false, error: "room_taken" };
  }

  const losers = new Set(
    state
      .filter((other) => sameSlot(row, other) && effectiveStatus(other, now) === "pending")
      .map((other) => other.id),
  );
  writeState(
    state.map((c) => {
      if (c.id === id) return { ...c, ...decided, status: "approved" as const };
      if (losers.has(c.id)) {
        return { ...c, ...decided, decisionNote: AUTO_REJECT_NOTE, status: "rejected" as const };
      }
      return c;
    }),
  );
  return { ok: true, data: { autoRejected: losers.size } };
}

/** Only from `pending`, before the start; overlapping `pending` requests become `rejected`. */
export function approveRoomRequest(id: string, note: string | null = null, now = new Date()) {
  return decide("approve", id, note, now);
}

/** Only from `pending`; the note is required, so the student knows why. */
export function rejectRoomRequest(id: string, note: string, now = new Date()) {
  return decide("reject", id, note, now);
}

/** The admin takes back an approval (the room is needed elsewhere); the note is required. */
export function cancelApprovedRoomRequest(id: string, note: string, now = new Date()) {
  return decide("cancel_approved", id, note, now);
}

/**
 * Demo only: a few requests from other students, so the admin page has something to show on
 * an empty demo (two on the same interval, one in the holidays when there are some within 30
 * days, one for more people than seats, one for FSEGA that an FMI admin does not see). The seed of TODO-69 does the same on Supabase.
 */
export function addDemoRoomRequests(now: Date = new Date()): void {
  const today = bucharestDate(now);
  // The first day 4..29 days ahead whose timetable is not known (holidays), else a week ahead.
  const unknownDay =
    Array.from({ length: 26 }, (_, index) => index + 4).find(
      (days) => teachingWeek(bucharestToUtc(addDays(today, days), "12:00")) === null,
    ) ?? 7;
  const at = (days: number, time: string) =>
    bucharestToUtc(addDays(today, days), time).toISOString();
  const row = (
    suffix: string,
    email: string,
    roomId: string,
    days: number,
    from: string,
    to: string,
    attendees: number,
    reason: string,
  ): DemoRoomRequest => ({
    id: `request-demo-${suffix}-${now.getTime().toString(36)}`,
    email,
    roomId,
    startsAt: at(days, from),
    endsAt: at(days, to),
    attendees,
    reason,
    status: "pending",
    decisionNote: null,
    decidedAt: null,
    decidedBy: null,
    createdAt: now.toISOString(),
  });
  writeState([
    ...readState(),
    row(
      "a",
      "ana.pop@stud.ubbcluj.ro",
      "c-510",
      2,
      "18:00",
      "20:00",
      12,
      "Repetăm prezentarea pentru proiectul colectiv și avem nevoie de proiector.",
    ),
    row(
      "b",
      "mihai.ionescu@stud.ubbcluj.ro",
      "c-510",
      2,
      "19:00",
      "21:00",
      25,
      "Sesiune de pregătire pentru examenul de algoritmi, cu tot anul.",
    ),
    row(
      "c",
      "ioana.marin@stud.ubbcluj.ro",
      "c-512",
      unknownDay,
      "10:00",
      "12:00",
      8,
      "Întâlnirea echipei de robotică pentru concursul din ianuarie.",
    ),
    row(
      "d",
      "radu.matei@stud.ubbcluj.ro",
      "l-001",
      3,
      "16:00",
      "18:00",
      40,
      "Atelier de Git pentru studenții din anul întâi, organizat de liga studenților.",
    ),
    ...rooms
      .filter((room) => facultyOfRoom(room.id) === "FSEGA")
      .slice(0, 1)
      .map((room) =>
        row(
          "e",
          "elena.stan@stud.ubbcluj.ro",
          room.id,
          2,
          "18:00",
          "20:00",
          10,
          "Pregătim studiul de caz pentru seminarul de marketing.",
        ),
      ),
  ]);
}
