import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type {
  AskToBorrowError,
  CancelLoanError,
  LoanBoardEntry,
  LoanStatus,
  MarkReturnedError,
  MyLoan,
  NewLoanRequest,
  OfferToLendError,
  QueryResult,
} from "../types";
import { dormError, knownOrThrow } from "./errors";

// TODO-50: lending things between neighbours. Who sees what (open requests: the whole dorm;
// accepted ones: only the two people) lives in the database (migration loan_requests); these
// wrappers only type the results. No frontend mock yet: the page is TODO-56.

/** The open requests of the dorm, your floor first; null when not in a dorm. */
export async function getLoanBoard(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<LoanBoardEntry[] | null> {
  const { data, error } = await supabase.rpc("dorm_loan_board");
  if (error) {
    knownOrThrow(error, ["not_member"] as const, "getLoanBoard");
    return null;
  }
  return (data ?? []).map((row) => ({
    id: row.id,
    item: row.item,
    note: row.note ?? null,
    neededUntil: row.needed_until ?? null,
    floor: row.floor ?? null,
    requesterName: row.requester_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    isMine: row.is_mine,
  }));
}

/** My requests (open, accepted, recently returned) and the loans I gave, accepted ones first. */
export async function getMyLoans(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<MyLoan[]> {
  const { data, error } = await supabase.rpc("my_loans");
  if (error) throw new Error(`getMyLoans: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    item: row.item,
    note: row.note ?? null,
    status: row.status as LoanStatus,
    role: row.role as MyLoan["role"],
    otherName: row.other_name ?? null,
    otherRoomNumber: row.other_room_number ?? null,
    neededUntil: row.needed_until ?? null,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at ?? null,
    returnedAt: row.returned_at ?? null,
  }));
}

export async function askToBorrow(
  input: NewLoanRequest,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ id: string }, AskToBorrowError>> {
  const { data, error } = await supabase.rpc("ask_to_borrow", {
    p_item: input.item,
    p_note: input.note ?? undefined,
    p_needed_until: input.neededUntil ?? undefined,
  });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_member", "invalid", "too_many_requests"] as const),
    };
  }
  return { ok: true, data: { id: data } };
}

/** "I have one": the first neighbour to offer takes the request. */
export async function offerToLend(
  requestId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, OfferToLendError>> {
  const { error } = await supabase.rpc("offer_to_lend", { p_request_id: requestId });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_found", "own_request", "already_taken", "expired"] as const),
    };
  }
  return { ok: true, data: null };
}

/** The lender confirms they got the thing back. */
export async function markReturned(
  requestId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, MarkReturnedError>> {
  const { error } = await supabase.rpc("mark_returned", { p_request_id: requestId });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_found", "not_allowed", "not_accepted"] as const),
    };
  }
  return { ok: true, data: null };
}

/** The requester withdraws a request nobody has taken yet. */
export async function cancelLoanRequest(
  requestId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, CancelLoanError>> {
  const { error } = await supabase.rpc("cancel_loan_request", { p_request_id: requestId });
  if (error) return { ok: false, error: dormError(error, ["not_found", "not_open"] as const) };
  return { ok: true, data: null };
}
