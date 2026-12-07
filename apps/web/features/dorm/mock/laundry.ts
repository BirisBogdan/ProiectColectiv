// Mock of features/dorm/queries/laundry.ts (TODO-44) and of the machine part of
// features/dorm/queries/machines.ts (TODO-45).

import { addDays, bucharestDate, bucharestToUtc } from "../lib/time";
import {
  DEMO_MACHINES,
  OTHERS_NOT_WORKING,
  isDemoDormAdmin,
  latency,
  newId,
  readSession,
  readState,
  writeState,
  type DemoState,
} from "./store";
import type {
  BookError,
  CancelBookingError,
  SetReminderError,
  LaundryBooking,
  LaundryMachine,
  LaundryMachineDay,
  MachineIssueError,
  MachineIssueKind,
  MachineStatusValue,
  QueryResult,
  SetMachineStatusError,
  SlotState,
} from "./types";

// Demo rules, as in TODO-44, until the pilot dorm tells us its own.
export const SLOT_MINUTES = 90;
export const OPENS_AT = "07:00";
export const CLOSES_AT = "23:00";
export const BOOK_AHEAD_DAYS = 7;
export const MAX_FUTURE_BOOKINGS = 2;
export const POSSIBLY_BROKEN_THRESHOLD = 3;

const SLOT_MS = SLOT_MINUTES * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Slot start instants of a Bucharest day: 07:00, 08:30, … while the slot ends by 23:00. */
export function slotStarts(date: string): Date[] {
  const opens = bucharestToUtc(date, OPENS_AT).getTime();
  const closes = bucharestToUtc(date, CLOSES_AT).getTime();
  const starts: Date[] = [];
  for (let start = opens; start + SLOT_MS <= closes; start += SLOT_MS) starts.push(new Date(start));
  return starts;
}

/** Demo stand-in for other residents' bookings: about one slot in four, always the same. */
export function bookedByOthers(machineId: string, startsAt: string): boolean {
  let hash = 0;
  for (const char of `${machineId}|${startsAt}`) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash) % 4 === 0;
}

function machinesOf(state: DemoState): LaundryMachine[] {
  return DEMO_MACHINES.map((machine) => ({
    ...machine,
    status: state.machineStatus[machine.id] ?? machine.status,
  }));
}

function issuesIn24h(state: DemoState, machineId: string, now: Date): number {
  const mine = state.issues.filter(
    (issue) =>
      issue.machineId === machineId &&
      issue.kind === "not_working" &&
      now.getTime() - new Date(issue.createdAt).getTime() < DAY_MS,
  );
  // Once the admin has set a status, the seeded reports count as closed.
  const others = state.machineStatus[machineId] ? 0 : (OTHERS_NOT_WORKING[machineId] ?? 0);
  return others + new Set(mine.map((issue) => issue.email)).size;
}

export function laundryDayFor(
  state: DemoState,
  email: string,
  date: string,
  now: Date,
): LaundryMachineDay[] {
  return machinesOf(state)
    .filter((machine) => machine.status !== "retired")
    .map((machine) => ({
      machine,
      possiblyBroken: issuesIn24h(state, machine.id, now) >= POSSIBLY_BROKEN_THRESHOLD,
      slots: slotStarts(date).map((start) => {
        const startsAt = start.toISOString();
        const endsAt = new Date(start.getTime() + SLOT_MS).toISOString();
        const active = state.bookings.find(
          (booking) =>
            booking.machineId === machine.id &&
            booking.status === "active" &&
            booking.startsAt === startsAt,
        );
        let state_: SlotState;
        if (start <= now) state_ = "past";
        else if (active?.email === email) state_ = "mine";
        else if (active || bookedByOthers(machine.id, startsAt)) state_ = "booked";
        else state_ = "free";
        return state_ === "mine"
          ? { startsAt, endsAt, state: state_, bookingId: active!.id }
          : { startsAt, endsAt, state: state_ };
      }),
    }));
}

/** Every machine's slots on a Bucharest day. Never says who booked a slot. */
export async function getLaundryDay(
  date: string,
  now = new Date(),
): Promise<QueryResult<LaundryMachineDay[], "not_member">> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session || !state.members[session.email]) return { ok: false, error: "not_member" };
  return { ok: true, data: laundryDayFor(state, session.email, date, now) };
}

export async function bookSlot(
  machineId: string,
  startsAt: string,
  now = new Date(),
): Promise<QueryResult<LaundryBooking, BookError>> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session || !state.members[session.email]) return { ok: false, error: "not_member" };
  const machine = machinesOf(state).find((candidate) => candidate.id === machineId);
  if (!machine || machine.status !== "working") return { ok: false, error: "machine_unavailable" };

  const start = new Date(startsAt);
  const date = bucharestDate(start);
  const lastDay = addDays(bucharestDate(now), BOOK_AHEAD_DAYS - 1);
  const isSlotStart = slotStarts(date).some((slot) => slot.getTime() === start.getTime());
  if (!isSlotStart || start <= now || date > lastDay) return { ok: false, error: "invalid_slot" };

  const taken =
    bookedByOthers(machineId, start.toISOString()) ||
    state.bookings.some(
      (booking) =>
        booking.machineId === machineId &&
        booking.status === "active" &&
        booking.startsAt === start.toISOString(),
    );
  if (taken) return { ok: false, error: "slot_taken" };

  const upcoming = state.bookings.filter(
    (booking) =>
      booking.email === session.email &&
      booking.status === "active" &&
      new Date(booking.startsAt) > now,
  );
  if (upcoming.length >= MAX_FUTURE_BOOKINGS) return { ok: false, error: "too_many_bookings" };

  const booking = {
    id: newId("booking"),
    email: session.email,
    machineId,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + SLOT_MS).toISOString(),
    status: "active" as const,
    cancelReason: null,
    remind: true,
  };
  writeState({ ...state, bookings: [...state.bookings, booking] });
  return { ok: true, data: { ...booking, machineLabel: machine.label } };
}

export async function cancelBooking(
  bookingId: string,
  now = new Date(),
): Promise<QueryResult<null, CancelBookingError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const booking = state.bookings.find(
    (candidate) => candidate.id === bookingId && candidate.email === session?.email,
  );
  if (!booking || booking.status !== "active") return { ok: false, error: "not_found" };
  if (new Date(booking.startsAt) <= now) return { ok: false, error: "already_started" };
  writeState({
    ...state,
    bookings: state.bookings.map((candidate) =>
      candidate === booking ? { ...candidate, status: "cancelled" } : candidate,
    ),
  });
  return { ok: true, data: null };
}

/** Turns the reminder email on or off for one of the user's own upcoming bookings (TODO-57). */
export async function setBookingReminder(
  bookingId: string,
  remind: boolean,
  now = new Date(),
): Promise<QueryResult<null, SetReminderError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const booking = state.bookings.find(
    (candidate) => candidate.id === bookingId && candidate.email === session?.email,
  );
  if (!booking || booking.status !== "active" || new Date(booking.startsAt) <= now) {
    return { ok: false, error: "not_found" };
  }
  writeState({
    ...state,
    bookings: state.bookings.map((candidate) =>
      candidate === booking ? { ...candidate, remind } : candidate,
    ),
  });
  return { ok: true, data: null };
}

/**
 * The user's bookings that have not ended: active ones and the ones cancelled by the
 * administrator (with the reason), soonest first. Their own cancellations are left out.
 */
export async function getMyBookings(now = new Date()): Promise<LaundryBooking[]> {
  await latency();
  const session = readSession();
  if (!session) return [];
  const state = readState();
  const labels = new Map(DEMO_MACHINES.map((machine) => [machine.id, machine.label]));
  return state.bookings
    .filter(
      (booking) =>
        booking.email === session.email &&
        new Date(booking.endsAt) > now &&
        (booking.status === "active" || booking.cancelReason !== null),
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((booking) => ({
      id: booking.id,
      machineId: booking.machineId,
      machineLabel: labels.get(booking.machineId) ?? booking.machineId,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      status: booking.status,
      cancelReason: booking.cancelReason,
      remind: booking.remind !== false,
    }));
}

/** At most one open report per person and machine, like report_machine_issue. */
export async function reportMachineIssue(
  machineId: string,
  kind: MachineIssueKind,
  note: string,
  now = new Date(),
): Promise<QueryResult<null, MachineIssueError>> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session || !state.members[session.email]) return { ok: false, error: "not_member" };
  const open = state.issues.some(
    (issue) => issue.email === session.email && issue.machineId === machineId,
  );
  if (open) return { ok: false, error: "already_reported" };
  writeState({
    ...state,
    issues: [
      ...state.issues,
      { email: session.email, machineId, kind, note: note.trim(), createdAt: now.toISOString() },
    ],
  });
  return { ok: true, data: null };
}

/**
 * Future active bookings on a machine, everyone's, so the dorm_admin's confirmation can say
 * how many "Scoate din uz" cancels. TODO-45 has no such function yet: noted in TODO.md.
 */
export async function countFutureBookings(machineId: string, now = new Date()): Promise<number> {
  await latency(100);
  const state = readState();
  let count = state.bookings.filter(
    (booking) =>
      booking.machineId === machineId &&
      booking.status === "active" &&
      new Date(booking.startsAt) > now,
  ).length;
  for (let day = 0; day < BOOK_AHEAD_DAYS; day++) {
    for (const start of slotStarts(addDays(bucharestDate(now), day))) {
      if (start > now && bookedByOthers(machineId, start.toISOString())) count++;
    }
  }
  return count;
}

/** dorm_admin only. Out of order or retired cancels future bookings; working closes issues. */
export async function setMachineStatus(
  machineId: string,
  status: MachineStatusValue,
  now = new Date(),
): Promise<QueryResult<null, SetMachineStatusError>> {
  await latency();
  const session = readSession();
  if (!session || !isDemoDormAdmin(session.email)) return { ok: false, error: "not_dorm_admin" };
  const state = readState();
  writeState({
    ...state,
    machineStatus: { ...state.machineStatus, [machineId]: status },
    bookings:
      status === "working"
        ? state.bookings
        : state.bookings.map((booking) =>
            booking.machineId === machineId &&
            booking.status === "active" &&
            new Date(booking.startsAt) > now
              ? { ...booking, status: "cancelled", cancelReason: "machine_out_of_order" }
              : booking,
          ),
    issues:
      status === "working"
        ? state.issues.filter((issue) => issue.machineId !== machineId)
        : state.issues,
  });
  return { ok: true, data: null };
}
