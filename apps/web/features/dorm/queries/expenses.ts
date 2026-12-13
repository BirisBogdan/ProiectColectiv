import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import type {
  AddExpenseError,
  DeleteExpenseError,
  NewExpense,
  QueryResult,
  RecordSettlementError,
  RoomBalance,
  RoomExpense,
} from "../types";
import { dormError, knownOrThrow } from "./errors";

// TODO-49: shared room expenses. The app only keeps notes: no money moves through it. The split,
// the 48-hour delete window and the balances live in the database (migration expenses); these
// wrappers only type the results. Amounts are in bani (1/100 leu). No frontend mock yet: the
// page is TODO-55.

/**
 * The user id that stands for a former resident who deleted their account (TODO-62): their
 * expenses and shares stay with a null id, and room_balances() lists them under this id as
 * "Fost rezident", so names resolve the same way for everyone.
 */
export const FORMER_RESIDENT_ID = "00000000-0000-0000-0000-000000000000";

/** How long the person who recorded an expense can still delete it (delete_expense). */
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** 1234 -> "12,34 lei"; the sign is kept ("-10,00 lei"). */
export function formatLei(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")} lei`;
}

/** Who has to receive (positive) or give (negative), in bani; null when not in a room. */
export async function getRoomBalances(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<RoomBalance[] | null> {
  const { data, error } = await supabase.rpc("room_balances");
  if (error) {
    knownOrThrow(error, ["not_member"] as const, "getRoomBalances");
    return null;
  }
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    balanceCents: Number(row.balance_cents),
    isMe: row.is_me,
    isActive: row.is_active,
  }));
}

/** The room's expenses that are not deleted, newest first; null when not in a room. */
export async function getRoomExpenses(
  now = new Date(),
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<RoomExpense[] | null> {
  const { data: roomId, error: roomError } = await supabase.rpc("my_dorm_room_id");
  if (roomError) throw new Error(`getRoomExpenses: ${roomError.message}`);
  if (!roomId) return null;
  const { data: auth } = await supabase.auth.getClaims();
  const me = auth?.claims.sub;

  const { data, error } = await supabase
    .from("expenses")
    .select(
      "id, description, amount_cents, spent_on, paid_by, created_by, created_at, expense_splits(user_id, share_cents)",
    )
    .is("deleted_at", null)
    .order("spent_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(`getRoomExpenses: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    description: row.description,
    amountCents: row.amount_cents,
    spentOn: row.spent_on,
    paidBy: row.paid_by ?? FORMER_RESIDENT_ID,
    createdAt: row.created_at,
    shares: row.expense_splits.map((s) => ({
      userId: s.user_id ?? FORMER_RESIDENT_ID,
      shareCents: s.share_cents,
    })),
    canDelete:
      row.created_by === me &&
      now.getTime() - new Date(row.created_at).getTime() < DELETE_WINDOW_MS,
  }));
}

/** Records an expense, split equally; the bani that do not divide go to the payer. */
export async function addExpense(
  input: NewExpense,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ id: string }, AddExpenseError>> {
  const { data, error } = await supabase.rpc("add_expense", {
    p_amount_cents: input.amountCents,
    p_description: input.description,
    p_spent_on: input.spentOn,
    p_paid_by: input.paidBy,
    p_split_between: input.splitBetween,
  });
  if (error) return { ok: false, error: dormError(error, ["not_member", "invalid"] as const) };
  return { ok: true, data: { id: data } };
}

/** Only who recorded it, within 48 hours. */
export async function deleteExpense(
  id: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, DeleteExpenseError>> {
  const { error } = await supabase.rpc("delete_expense", { p_id: id });
  if (error) {
    return {
      ok: false,
      error: dormError(error, ["not_found", "not_allowed", "too_late"] as const),
    };
  }
  return { ok: true, data: null };
}

/** "I gave them the money": the caller paid `toUserId` back, outside the app. */
export async function recordSettlement(
  toUserId: string,
  amountCents: number,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<{ id: string }, RecordSettlementError>> {
  const { data, error } = await supabase.rpc("record_settlement", {
    p_to_user: toUserId,
    p_amount_cents: amountCents,
  });
  if (error) return { ok: false, error: dormError(error, ["not_member", "invalid"] as const) };
  return { ok: true, data: { id: data } };
}
