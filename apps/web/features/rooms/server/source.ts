import { createServerSupabase } from "@/lib/supabase/server";
import type { Building, Room, ScheduleEntry, StatusResult } from "../types";
import { demoSource } from "./demo-source";
import { supabaseSource } from "./supabase-source";

/** A room with its building name and its status at a given moment (no check-ins, no reports). */
export interface RoomRow extends Room, StatusResult {
  buildingName: string;
}

/**
 * Where the rooms, the timetable and the status come from (TODO-31).
 *
 * The app reads Supabase (supabase-source.ts). The demo data of features/rooms/data/ is kept
 * as a second source for the unit tests and the end-to-end tests, which run without a database
 * (demo-source.ts). Both give the same shapes, so list-rooms.ts, get-room.ts, get-week.ts and
 * get-plan.ts do not know which one they read.
 */
export interface RoomsSource {
  buildings(): Promise<Building[]>;
  /** Every room (or only `roomId`) with its status at `now`. In Supabase: room_status. */
  roomsWithStatus(now: Date, roomId?: string): Promise<RoomRow[]>;
  /**
   * The classes and the approved requests (`kind`, TODO-71) on the day of `now` (Romanian time),
   * odd/even weeks already applied; no classes outside the teaching periods.
   */
  entriesOn(now: Date, roomId?: string): Promise<ScheduleEntry[]>;
  /**
   * Every class of the room in the timetable, whatever the week (`weeks` is set for odd/even-only
   * classes), plus the requests approved in the week of `now` (`kind`, TODO-71).
   */
  weekEntries(roomId: string, now: Date): Promise<ScheduleEntry[]>;
  roomExists(roomId: string): Promise<boolean>;
}

let override: RoomsSource | null = null;

/** Tests only: read from this source instead of the one chosen by the environment. `null` undoes it. */
export function setRoomsSource(source: RoomsSource | null): void {
  override = source;
}

/**
 * The source for this request. Supabase, unless ROOMS_DATA_SOURCE=demo is set (unit tests,
 * end-to-end tests). A missing Supabase configuration is an error, never a silent switch to the
 * demo data: a deployment must not show made-up rooms as if they were real.
 */
export function getRoomsSource(): RoomsSource {
  if (override) return override;
  if (process.env.ROOMS_DATA_SOURCE === "demo") return demoSource;
  return supabaseSource(createServerSupabase());
}
