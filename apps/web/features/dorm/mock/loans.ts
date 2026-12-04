// Mock of features/dorm/queries/loans.ts (TODO-50): the rules of ask_to_borrow, offer_to_lend,
// mark_returned, cancel_loan_request, dorm_loan_board and my_loans, so the loans page (TODO-56)
// behaves as it will on Supabase. User ids are the demo emails; the UI only sees display names.

import type {
  AskToBorrowError,
  CancelLoanError,
  LoanBoardEntry,
  MarkReturnedError,
  MyLoan,
  NewLoanRequest,
  OfferToLendError,
} from "../types";
import { roomOf } from "./dorm";
import {
  latency,
  newId,
  readSession,
  readState,
  writeState,
  type DemoLoan,
  type DemoState,
} from "./store";
import type { QueryResult } from "./types";

/** loan_request_lifetime(): an open request is gone from the board after 3 days. */
export const LOAN_LIFETIME_MS = 3 * 24 * 60 * 60 * 1000;
/** At most 3 open requests per person. */
export const MAX_OPEN_REQUESTS = 3;
/** my_loans() keeps returned loans for 30 days. */
const RETURNED_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const displayName = (email: string) => email.split("@")[0];

// Like the demo rows TODO-50 adds to seed.sql: one on each floor and one that has expired.
function seedLoans(now: Date): DemoLoan[] {
  const at = (offset: number) => new Date(now.getTime() + offset).toISOString();
  const open = (
    id: string,
    requester: string,
    floor: number,
    item: string,
    note: string | null,
    created: number,
  ): DemoLoan => ({
    id,
    requester: `${requester}@stud.ubbcluj.ro`,
    floor,
    item,
    note,
    neededUntil: null,
    status: "open",
    lender: null,
    createdAt: at(created),
    acceptedAt: null,
    returnedAt: null,
  });
  return [
    open("loan-seed-1", "ana.pop", 1, "Fier de călcat", "Pentru o cămașă, 10 minute.", -2 * HOUR),
    open("loan-seed-2", "andrei.toma", 2, "Uscător de rufe", null, -20 * HOUR),
    open("loan-seed-3", "elena.rus", 2, "Tigaie", "Expirat: nu trebuie să apară.", -4 * 24 * HOUR),
  ];
}

function loansOf(state: DemoState, now: Date): DemoLoan[] {
  return state.loans ?? seedLoans(now);
}

function isExpired(loan: DemoLoan, now: Date): boolean {
  return now.getTime() - new Date(loan.createdAt).getTime() >= LOAN_LIFETIME_MS;
}

function save(state: DemoState, loans: DemoLoan[]) {
  writeState({ ...state, loans });
}

/** Open, unexpired requests of the dorm: the caller's floor first, then the newest. */
export async function getLoanBoard(now = new Date()): Promise<LoanBoardEntry[] | null> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return null;
  return loansOf(state, now)
    .filter((loan) => loan.status === "open" && !isExpired(loan, now))
    .sort(
      (a, b) =>
        Number(b.floor === room.floor) - Number(a.floor === room.floor) ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .map((loan) => ({
      id: loan.id,
      item: loan.item,
      note: loan.note,
      neededUntil: loan.neededUntil,
      floor: loan.floor,
      requesterName: displayName(loan.requester),
      createdAt: loan.createdAt,
      expiresAt: new Date(new Date(loan.createdAt).getTime() + LOAN_LIFETIME_MS).toISOString(),
      isMine: loan.requester === session.email,
    }));
}

/** My requests and the loans I gave: accepted first, then open, then recently returned. */
export async function getMyLoans(now = new Date()): Promise<MyLoan[]> {
  await latency();
  const session = readSession();
  const state = readState();
  if (!session) return [];
  const rank = { accepted: 0, open: 1, returned: 2, cancelled: 3 } as const;
  return loansOf(state, now)
    .filter((loan) => loan.requester === session.email || loan.lender === session.email)
    .filter(
      (loan) =>
        loan.status === "accepted" ||
        (loan.status === "open" && !isExpired(loan, now)) ||
        (loan.status === "returned" &&
          loan.returnedAt !== null &&
          now.getTime() - new Date(loan.returnedAt).getTime() < RETURNED_KEPT_MS),
    )
    .sort((a, b) => rank[a.status] - rank[b.status] || b.createdAt.localeCompare(a.createdAt))
    .map((loan) => {
      const borrower = loan.requester === session.email;
      const other = borrower ? loan.lender : loan.requester;
      return {
        id: loan.id,
        item: loan.item,
        note: loan.note,
        status: loan.status as MyLoan["status"],
        role: borrower ? "borrower" : "lender",
        otherName: other ? displayName(other) : null,
        // Only the other person's current room number, for the handover.
        otherRoomNumber: other ? (roomOf(state, other)?.number ?? null) : null,
        neededUntil: loan.neededUntil,
        createdAt: loan.createdAt,
        acceptedAt: loan.acceptedAt,
        returnedAt: loan.returnedAt,
      };
    });
}

export async function askToBorrow(
  input: NewLoanRequest,
  now = new Date(),
): Promise<QueryResult<{ id: string }, AskToBorrowError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const room = session ? roomOf(state, session.email) : null;
  if (!session || !room) return { ok: false, error: "not_member" };
  const item = input.item.trim();
  const note = input.note?.trim() || null;
  if (
    item.length < 2 ||
    item.length > 80 ||
    (note?.length ?? 0) > 300 ||
    (input.neededUntil !== null && new Date(input.neededUntil).getTime() <= now.getTime())
  ) {
    return { ok: false, error: "invalid" };
  }
  const loans = loansOf(state, now);
  const open = loans.filter(
    (loan) => loan.requester === session.email && loan.status === "open" && !isExpired(loan, now),
  );
  if (open.length >= MAX_OPEN_REQUESTS) return { ok: false, error: "too_many_requests" };

  const row: DemoLoan = {
    id: newId("loan"),
    requester: session.email,
    floor: room.floor,
    item,
    note,
    neededUntil: input.neededUntil,
    status: "open",
    lender: null,
    createdAt: now.toISOString(),
    acceptedAt: null,
    returnedAt: null,
  };
  save(state, [...loans, row]);
  return { ok: true, data: { id: row.id } };
}

/** "Îl am eu": the first neighbour who offers takes the request. */
export async function offerToLend(
  requestId: string,
  now = new Date(),
): Promise<QueryResult<null, OfferToLendError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const loans = loansOf(state, now);
  const loan = loans.find((candidate) => candidate.id === requestId);
  if (!session || !roomOf(state, session.email) || !loan || loan.status === "cancelled") {
    return { ok: false, error: "not_found" };
  }
  if (loan.requester === session.email) return { ok: false, error: "own_request" };
  if (loan.status !== "open") return { ok: false, error: "already_taken" };
  if (isExpired(loan, now)) return { ok: false, error: "expired" };
  save(
    state,
    loans.map((candidate) =>
      candidate === loan
        ? { ...candidate, status: "accepted", lender: session.email, acceptedAt: now.toISOString() }
        : candidate,
    ),
  );
  return { ok: true, data: null };
}

/** "Mi l-a dat înapoi": only the lender. */
export async function markReturned(
  requestId: string,
  now = new Date(),
): Promise<QueryResult<null, MarkReturnedError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const loans = loansOf(state, now);
  const loan = loans.find((candidate) => candidate.id === requestId);
  if (!session || !loan || (loan.requester !== session.email && loan.lender !== session.email)) {
    return { ok: false, error: "not_found" };
  }
  if (loan.lender !== session.email) return { ok: false, error: "not_allowed" };
  if (loan.status !== "accepted") return { ok: false, error: "not_accepted" };
  save(
    state,
    loans.map((candidate) =>
      candidate === loan
        ? { ...candidate, status: "returned", returnedAt: now.toISOString() }
        : candidate,
    ),
  );
  return { ok: true, data: null };
}

/** The requester withdraws a request nobody has taken yet. */
export async function cancelLoanRequest(
  requestId: string,
  now = new Date(),
): Promise<QueryResult<null, CancelLoanError>> {
  await latency();
  const session = readSession();
  const state = readState();
  const loans = loansOf(state, now);
  const loan = loans.find((candidate) => candidate.id === requestId);
  if (!session || !loan || loan.requester !== session.email) {
    return { ok: false, error: "not_found" };
  }
  if (loan.status !== "open") return { ok: false, error: "not_open" };
  save(
    state,
    loans.map((candidate) =>
      candidate === loan ? { ...candidate, status: "cancelled" } : candidate,
    ),
  );
  return { ok: true, data: null };
}
