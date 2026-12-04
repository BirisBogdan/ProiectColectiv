// Mock of features/dorm/queries/expenses.ts (TODO-49): the rules of add_expense, delete_expense,
// record_settlement and room_balances, so the expenses page (TODO-55) behaves as it will on
// Supabase. User ids are the demo emails; the UI only ever shows display names.

import { bucharestDate, isIsoDate } from "../lib/time";
import { MAX_CENTS, MIN_CENTS } from "../lib/money";
import type {
  AddExpenseError,
  DeleteExpenseError,
  NewExpense,
  RecordSettlementError,
  RoomBalance,
  RoomExpense,
} from "../types";
import { roomOf } from "./dorm";
import {
  DEMO_ROOMS,
  latency,
  newId,
  readSession,
  readState,
  writeState,
  type DemoExpense,
  type DemoSettlement,
  type DemoState,
} from "./store";
import type { QueryResult } from "./types";

/** Residents of a room as user ids (emails); the demo residents get an @stud address. */
export function residentEmails(state: DemoState, roomId: string): string[] {
  const room = DEMO_ROOMS.find((candidate) => candidate.id === roomId);
  if (!room) return [];
  const accounts = Object.entries(state.members)
    .filter(([, memberRoom]) => memberRoom === roomId)
    .map(([email]) => email);
  return [...room.others.map((name) => `${name}@stud.ubbcluj.ro`), ...accounts];
}

/** How long whoever recorded an expense can still delete it (delete_expense). */
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;

const displayName = (email: string) => email.split("@")[0];

function roomExpenses(state: DemoState, roomId: string): DemoExpense[] {
  return (state.expenses ?? []).filter((row) => row.roomId === roomId);
}

function roomSettlements(state: DemoState, roomId: string): DemoSettlement[] {
  return (state.settlements ?? []).filter((row) => row.roomId === roomId);
}

/** Everyone who ever had an expense, a share or a settlement in the room. */
function peopleWithHistory(state: DemoState, roomId: string): Set<string> {
  const people = new Set<string>();
  for (const row of roomExpenses(state, roomId)) {
    if (row.deletedAt) continue;
    people.add(row.paidBy);
    row.shares.forEach((share) => people.add(share.userId));
  }
  for (const row of roomSettlements(state, roomId)) {
    people.add(row.fromUser);
    people.add(row.toUser);
  }
  return people;
}

/** The equal split of add_expense: the bani that do not divide go to the payer if they share it,
 * otherwise one each to the first people in the sorted list. */
export function splitEqually(
  amountCents: number,
  paidBy: string,
  people: string[],
): { userId: string; shareCents: number }[] {
  const sorted = [...new Set(people)].sort();
  const base = Math.floor(amountCents / sorted.length);
  const rest = amountCents - base * sorted.length;
  const payerShares = sorted.includes(paidBy);
  return sorted.map((userId, index) => ({
    userId,
    shareCents: base + (payerShares ? (userId === paidBy ? rest : 0) : index < rest ? 1 : 0),
  }));
}

/** What each person has to receive (positive) or give (negative), from the rows; never stored. */
export function balancesFor(state: DemoState, roomId: string, me: string): RoomBalance[] {
  const active = new Set(residentEmails(state, roomId));
  const totals = new Map<string, number>();
  const add = (user: string, cents: number) => totals.set(user, (totals.get(user) ?? 0) + cents);
  active.forEach((user) => add(user, 0));
  for (const row of roomExpenses(state, roomId)) {
    if (row.deletedAt) continue;
    add(row.paidBy, row.amountCents);
    row.shares.forEach((share) => add(share.userId, -share.shareCents));
  }
  for (const row of roomSettlements(state, roomId)) {
    add(row.fromUser, row.amountCents);
    add(row.toUser, -row.amountCents);
  }
  return [...totals.entries()]
    .map(([userId, balanceCents]) => ({
      userId,
      displayName: displayName(userId),
      balanceCents,
      isMe: userId === me,
      isActive: active.has(userId),
    }))
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.displayName.localeCompare(b.displayName));
}

export async function getRoomBalances(): Promise<RoomBalance[] | null> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return null;
  return balancesFor(state, room.id, session.email);
}

/** The room's expenses that are not deleted, newest first. */
export async function getRoomExpenses(now = new Date()): Promise<RoomExpense[] | null> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return null;
  return roomExpenses(state, room.id)
    .filter((row) => row.deletedAt === null)
    .sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt))
    .map((row) => ({
      id: row.id,
      description: row.description,
      amountCents: row.amountCents,
      spentOn: row.spentOn,
      paidBy: row.paidBy,
      createdAt: row.createdAt,
      shares: row.shares,
      canDelete:
        row.createdBy === session.email &&
        now.getTime() - new Date(row.createdAt).getTime() < DELETE_WINDOW_MS,
    }));
}

export async function addExpense(
  input: NewExpense,
  now = new Date(),
): Promise<QueryResult<{ id: string }, AddExpenseError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return { ok: false, error: "not_member" };

  const residents = new Set(residentEmails(state, room.id));
  const description = input.description.trim();
  const people = [...new Set(input.splitBetween)];
  const paidBy = input.paidBy || session.email;
  if (
    !Number.isInteger(input.amountCents) ||
    input.amountCents < MIN_CENTS ||
    input.amountCents > MAX_CENTS ||
    description.length < 2 ||
    description.length > 120 ||
    !isIsoDate(input.spentOn) ||
    input.spentOn > bucharestDate(now) ||
    people.length === 0 ||
    ![...people, paidBy].every((user) => residents.has(user))
  ) {
    return { ok: false, error: "invalid" };
  }

  const row: DemoExpense = {
    id: newId("expense"),
    roomId: room.id,
    paidBy,
    amountCents: input.amountCents,
    description,
    spentOn: input.spentOn,
    createdBy: session.email,
    createdAt: now.toISOString(),
    deletedAt: null,
    shares: splitEqually(input.amountCents, paidBy, people),
  };
  writeState({ ...state, expenses: [...(state.expenses ?? []), row] });
  return { ok: true, data: { id: row.id } };
}

/** Only who recorded it, within 48 hours; the row stays, marked deleted. */
export async function deleteExpense(
  id: string,
  now = new Date(),
): Promise<QueryResult<null, DeleteExpenseError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  const row = room
    ? roomExpenses(state, room.id).find((candidate) => candidate.id === id)
    : undefined;
  if (!session || !row || row.deletedAt !== null) return { ok: false, error: "not_found" };
  if (row.createdBy !== session.email) return { ok: false, error: "not_allowed" };
  if (now.getTime() - new Date(row.createdAt).getTime() >= DELETE_WINDOW_MS) {
    return { ok: false, error: "too_late" };
  }
  writeState({
    ...state,
    expenses: (state.expenses ?? []).map((candidate) =>
      candidate === row ? { ...candidate, deletedAt: now.toISOString() } : candidate,
    ),
  });
  return { ok: true, data: null };
}

/** "I gave them the money": the caller paid `toUserId` back, outside the app. */
export async function recordSettlement(
  toUserId: string,
  amountCents: number,
  now = new Date(),
): Promise<QueryResult<{ id: string }, RecordSettlementError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return { ok: false, error: "not_member" };
  const known =
    residentEmails(state, room.id).includes(toUserId) ||
    peopleWithHistory(state, room.id).has(toUserId);
  if (
    !Number.isInteger(amountCents) ||
    amountCents < MIN_CENTS ||
    amountCents > MAX_CENTS ||
    toUserId === session.email ||
    !known
  ) {
    return { ok: false, error: "invalid" };
  }
  const row: DemoSettlement = {
    id: newId("settlement"),
    roomId: room.id,
    fromUser: session.email,
    toUser: toUserId,
    amountCents,
    createdAt: now.toISOString(),
  };
  writeState({ ...state, settlements: [...(state.settlements ?? []), row] });
  return { ok: true, data: { id: row.id } };
}
