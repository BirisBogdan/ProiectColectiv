import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import {
  BOOK_ERRORS,
  type BookError,
  type CancelBookingError,
  type CancelReason,
  type LaundryBooking,
  type LaundryMachineDay,
  type MachineKind,
  type MachineStatusValue,
  type QueryResult,
  type SlotState,
} from "../types";
import { dormError, knownOrThrow } from "./errors";

// TODO-44: laundry bookings. The rules (90-minute slots, 07:00-23:00, 7 days ahead, 2 future
// bookings) and the no-overlap constraint live in the database (migration laundry_bookings);
// these wrappers only type the results. Same names and results as ../mock/laundry.ts.

type DayRow = {
  machine_id: string;
  machine_label: string;
  machine_kind: string;
  machine_status: string;
  possibly_broken: boolean;
  starts_at: string;
  ends_at: string;
  state: string;
  booking_id: string | null;
};

/** laundry_day() returns one row per machine and slot; the UI wants one entry per machine. */
export function groupLaundryDay(rows: DayRow[]): LaundryMachineDay[] {
  const days: LaundryMachineDay[] = [];
  const byMachine = new Map<string, LaundryMachineDay>();
  for (const row of rows) {
    let day = byMachine.get(row.machine_id);
    if (!day) {
      day = {
        machine: {
          id: row.machine_id,
          label: row.machine_label,
          kind: row.machine_kind as MachineKind,
          status: row.machine_status as MachineStatusValue,
        },
        possiblyBroken: row.possibly_broken,
        slots: [],
      };
      byMachine.set(row.machine_id, day);
      days.push(day);
    }
    const state = row.state as SlotState;
    day.slots.push(
      state === "mine" && row.booking_id
        ? { startsAt: row.starts_at, endsAt: row.ends_at, state, bookingId: row.booking_id }
        : { startsAt: row.starts_at, endsAt: row.ends_at, state },
    );
  }
  return days;
}

/** Every machine's slots on a Bucharest day ("YYYY-MM-DD"). Never says who booked a slot. */
export async function getLaundryDay(
  date: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<LaundryMachineDay[], "not_member">> {
  const { data: dormId, error: dormLookupError } = await supabase.rpc("my_dorm_id");
  if (dormLookupError) throw new Error(`getLaundryDay: ${dormLookupError.message}`);
  if (!dormId) return { ok: false, error: "not_member" };

  const { data, error } = await supabase.rpc("laundry_day", { p_dorm_id: dormId, p_date: date });
  if (error) {
    return { ok: false, error: knownOrThrow(error, ["not_member"] as const, "getLaundryDay") };
  }
  return { ok: true, data: groupLaundryDay(data ?? []) };
}

export async function bookSlot(
  machineId: string,
  startsAt: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<LaundryBooking, BookError>> {
  const { data, error } = await supabase.rpc("book_laundry_slot", {
    p_machine_id: machineId,
    p_starts_at: startsAt,
  });
  if (error) return { ok: false, error: dormError(error, BOOK_ERRORS) };
  const row = data?.[0];
  if (!row) return { ok: false, error: "failed" };
  return {
    ok: true,
    data: {
      id: row.id,
      machineId: row.machine_id,
      machineLabel: row.machine_label,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      status: row.status as LaundryBooking["status"],
      cancelReason: null,
    },
  };
}

export async function cancelBooking(
  bookingId: string,
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<QueryResult<null, CancelBookingError>> {
  const { error } = await supabase.rpc("cancel_laundry_booking", { p_booking_id: bookingId });
  if (error) {
    return { ok: false, error: dormError(error, ["not_found", "already_started"] as const) };
  }
  return { ok: true, data: null };
}

/**
 * The caller's bookings that have not ended: active ones and the ones cancelled because the
 * machine went out of order (with the reason), soonest first. Their own cancellations are left
 * out. RLS returns only the caller's rows.
 */
export async function getMyBookings(
  now = new Date(),
  supabase: SessionBrowserSupabase = createBrowserSupabase(),
): Promise<LaundryBooking[]> {
  const { data, error } = await supabase
    .from("laundry_bookings")
    .select("id, machine_id, starts_at, ends_at, status, cancel_reason, laundry_machines(label)")
    .gt("ends_at", now.toISOString())
    .or("status.eq.active,cancel_reason.eq.machine_out_of_order")
    .order("starts_at");
  if (error) throw new Error(`getMyBookings: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    machineId: row.machine_id,
    machineLabel: row.laundry_machines?.label ?? row.machine_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status as LaundryBooking["status"],
    cancelReason: (row.cancel_reason === "machine_out_of_order"
      ? "machine_out_of_order"
      : null) satisfies CancelReason,
  }));
}
