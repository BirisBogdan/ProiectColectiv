import type { ServerSupabase } from "@/lib/supabase/server";
import type { Building, RoomStatus, ScheduleEntry } from "../types";
import type { RoomRow, RoomsSource } from "./source";
import { bucharestNow } from "./time";

// The rooms, the timetable and the status read from Supabase (TODO-31).
//
// The status is computed by the database (room_status, through rooms_with_status), not by
// computeStatus: one place decides it for every client. The classes of the day come from
// room_day_entries, which applies the teaching periods and the odd/even weeks the same way.
// Both functions are in the migration rooms_public_read. The approved room requests come from
// room_approved_intervals (TODO-71), which gives only the room and the interval.

type Day = ScheduleEntry["day"];

const STATUSES: readonly RoomStatus[] = ["free", "occupied", "unknown"];

/** A failed query is an error for the route (500), never an empty list: no rooms is not "all free". */
function fail(what: string, error: { message: string }): never {
  throw new Error(`Supabase: could not read ${what}: ${error.message}`);
}

function toStatus(value: string | null): RoomStatus {
  // Anything the app does not know is "unknown", never "free" (CLAUDE.md §6).
  return STATUSES.find((s) => s === value) ?? "unknown";
}

function toDay(value: number): Day {
  if (Number.isInteger(value) && value >= 1 && value <= 7) return value as Day;
  throw new Error(`Supabase: day out of range in room_schedule: ${value}`);
}

/** "08:00:00" (a Postgres time) or "08:00" -> "08:00". */
function hhmm(value: string): string {
  return value.slice(0, 5);
}

function toWeeks(parity: string): ScheduleEntry["weeks"] {
  return parity === "odd" || parity === "even" ? parity : undefined;
}

interface ScheduleRowLike {
  room_id: string;
  day: number;
  start_time: string;
  end_time: string;
  subject: string;
  group_name: string;
  parity: string;
}

function toEntry(row: ScheduleRowLike): ScheduleEntry {
  const weeks = toWeeks(row.parity);
  return {
    roomId: row.room_id,
    day: toDay(row.day),
    start: hhmm(row.start_time),
    end: hhmm(row.end_time),
    subject: row.subject,
    group: row.group_name,
    ...(weeks ? { weeks } : {}),
  };
}

export function supabaseSource(db: ServerSupabase): RoomsSource {
  /** The requests approved in the week of `now`, as entries without any personal data. */
  async function approvedEntries(now: Date, roomId?: string): Promise<ScheduleEntry[]> {
    const { data, error } = await db.rpc("room_approved_intervals", {
      p_at: now.toISOString(),
      ...(roomId === undefined ? {} : { p_room_id: roomId }),
    });
    if (error) fail("room_approved_intervals", error);
    return (data ?? []).map((row) => ({
      roomId: row.room_id,
      day: toDay(row.day),
      start: row.start_time,
      end: row.end_time,
      subject: "Rezervată",
      group: "",
      kind: "approved_request",
    }));
  }

  return {
    async buildings() {
      const { data, error } = await db
        .from("buildings")
        .select("id, name, faculty, address")
        .order("id");
      if (error) fail("buildings", error);
      return (data ?? []).map((b): Building => ({
        id: b.id,
        name: b.name,
        // faculties.id is free text in the database; the contract only knows these two.
        faculty: b.faculty === "FSEGA" ? "FSEGA" : "FMI",
        address: b.address,
      }));
    },

    async roomsWithStatus(now, roomId) {
      const { data, error } = await db.rpc("rooms_with_status", {
        p_at: now.toISOString(),
        ...(roomId === undefined ? {} : { p_room_id: roomId }),
      });
      if (error) fail("rooms_with_status", error);
      return (data ?? []).map((r): RoomRow => ({
        id: r.id,
        buildingId: r.building_id,
        buildingName: r.building_name,
        code: r.code,
        floor: r.floor,
        capacity: r.capacity,
        hasOutlets: r.has_outlets,
        hasProjector: r.has_projector,
        status: toStatus(r.status),
        until: r.until ?? null,
      }));
    },

    async entriesOn(now, roomId) {
      const [{ data, error }, approved] = await Promise.all([
        db.rpc("room_day_entries", {
          p_at: now.toISOString(),
          ...(roomId === undefined ? {} : { p_room_id: roomId }),
        }),
        approvedEntries(now, roomId),
      ]);
      if (error) fail("room_day_entries", error);
      const { day } = bucharestNow(now);
      return [...(data ?? []).map(toEntry), ...approved.filter((e) => e.day === day)];
    },

    async weekEntries(roomId, now) {
      const [{ data, error }, approved] = await Promise.all([
        db
          .from("room_schedule")
          .select("room_id, day, start_time, end_time, subject, group_name, parity")
          .eq("room_id", roomId)
          .order("day")
          .order("start_time"),
        approvedEntries(now, roomId),
      ]);
      if (error) fail("room_schedule", error);
      return [...(data ?? []).map(toEntry), ...approved];
    },

    async roomExists(roomId) {
      const { data, error } = await db.from("rooms").select("id").eq("id", roomId).maybeSingle();
      if (error) fail("rooms", error);
      return data !== null;
    },
  };
}
