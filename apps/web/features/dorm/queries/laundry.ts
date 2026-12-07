import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import {
  BOOK_ERRORS,
  type BookError,
  type CancelBookingError,
  type CancelReason,
  type LaundryBooking,
  type LaundryMachineDay,
  type LaundrySlot,
  type MachineKind,
  type MachineStatusValue,
  type QueryResult,
  type SetReminderError,
  type SlotState,
} from "../types";

// TODO-44: typed wrappers for laundry booking RPCs and the caller's own bookings.
// Same signatures as ../mock/laundry.ts so the pages switch without changes.

function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}

/**
 * Every non-retired machine's slots for a Bucharest date (YYYY-MM-DD).
 * Never returns who booked a slot.
 */
export async function getLaundryDay(
  date: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<LaundryMachineDay[], "not_member">> {
  const { data: dormId, error: dormError } = await supabase.rpc("my_dorm_id");
  if (dormError) throw new Error(`getLaundryDay: ${dormError.message}`);
  if (!dormId) return { ok: false, error: "not_member" };

  const { data, error } = await supabase.rpc("laundry_day", {
    p_dorm_id: dormId,
    p_date: date,
  });
  if (error) {
    if (error.message === "not_member") return { ok: false, error: "not_member" };
    throw new Error(`getLaundryDay: ${error.message}`);
  }

  const byMachine = new Map<string, LaundryMachineDay>();
  for (const row of data ?? []) {
    let entry = byMachine.get(row.machine_id);
    if (!entry) {
      entry = {
        machine: {
          id: row.machine_id,
          label: row.machine_label,
          kind: row.machine_kind as MachineKind,
          status: row.machine_status as MachineStatusValue,
        },
        // "Posibil defectă": 3+ not_working reports from different people in 24 h (TODO-45).
        possiblyBroken: row.possibly_broken === true,
        slots: [],
      };
      byMachine.set(row.machine_id, entry);
    }

    const state = row.state as SlotState;
    const slot: LaundrySlot =
      state === "mine" && row.booking_id
        ? { startsAt: row.starts_at, endsAt: row.ends_at, state, bookingId: row.booking_id }
        : { startsAt: row.starts_at, endsAt: row.ends_at, state };
    entry.slots.push(slot);
  }

  return { ok: true, data: Array.from(byMachine.values()) };
}

/** Books a 90-minute slot on a working machine in the caller's dorm. */
export async function bookSlot(
  machineId: string,
  startsAt: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<LaundryBooking, BookError>> {
  const { data, error } = await supabase.rpc("book_laundry_slot", {
    p_machine_id: machineId,
    p_starts_at: startsAt,
  });
  if (error) {
    if (isOneOf(error.message, BOOK_ERRORS)) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "failed" };
  return {
    ok: true,
    data: {
      id: row.id,
      machineId: row.machine_id,
      machineLabel: row.machine_label,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      status: row.status as "active" | "cancelled",
      cancelReason: (row.cancel_reason ?? null) as CancelReason,
      remind: true, // a new booking wants the reminder by default
    },
  };
}

/** Cancels one of the caller's own active bookings before it starts. */
export async function cancelBooking(
  bookingId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, CancelBookingError>> {
  const { error } = await supabase.rpc("cancel_laundry_booking", {
    p_booking_id: bookingId,
  });
  if (error) {
    if (error.message === "not_found" || error.message === "already_started") {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "failed" };
  }
  return { ok: true, data: null };
}

/**
 * The caller's bookings that have not ended yet: active ones and the ones cancelled by
 * an administrator (with cancel_reason), soonest first. Self-cancelled bookings are left out.
 */
export async function getMyBookings(
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<LaundryBooking[]> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("laundry_bookings")
    .select("id, machine_id, starts_at, ends_at, status, cancel_reason, remind, laundry_machines(label)")
    .gt("ends_at", nowIso)
    .or("status.eq.active,cancel_reason.not.is.null")
    .order("starts_at", { ascending: true });
  if (error) throw new Error(`getMyBookings: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id,
    machineId: row.machine_id,
    machineLabel: row.laundry_machines?.label ?? row.machine_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status as "active" | "cancelled",
    cancelReason: (row.cancel_reason ?? null) as CancelReason,
    remind: row.remind,
  }));
}

/** Turns the reminder email on or off for one of the caller's own upcoming bookings (TODO-57). */
export async function setBookingReminder(
  bookingId: string,
  remind: boolean,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, SetReminderError>> {
  const { error } = await supabase.rpc("set_laundry_reminder", {
    p_booking_id: bookingId,
    p_remind: remind,
  });
  if (error) {
    if (error.message === "not_found") return { ok: false, error: "not_found" };
    return { ok: false, error: "failed" };
  }
  return { ok: true, data: null };
}
