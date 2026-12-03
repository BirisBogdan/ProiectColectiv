import { createServerSupabase, type ServerSupabase } from "@/lib/supabase/server";
import type { Checkin } from "../types";
import { demoSource } from "./demo-source";

// Check-ins (TODO-34): stored in Supabase (table room_checkins, TODO-33), so they survive a
// restart and every server instance sees the same count. The rules live in the database:
// checkin_room (2 hours, one active check-in per signed-in person), checkout, and the view
// room_checkin_counts (counts only, never user_id). They never change the room status
// (CLAUDE.md §4).
//
// The in-memory store below is kept only for the unit and end-to-end tests, which run without
// a database (ROOMS_DATA_SOURCE=demo, like the rooms in source.ts). It follows the same rules.

/** Same value as c_ttl in checkin_room; the database decides, this is for the in-memory store. */
export const CHECKIN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export interface CheckinsStore {
  /** The new check-in, or null when the room does not exist (404 in the API). */
  add(roomId: string, now: Date): Promise<Checkin | null>;
  /** False when the check-in does not exist, has expired or has already ended. */
  remove(id: string, now: Date): Promise<boolean>;
  /** Active check-ins per room (all rooms, or only `roomId`), in one query. Rooms without any may be missing. */
  counts(now: Date, roomId?: string): Promise<Map<string, number>>;
}

// --- in-memory store (tests only) --------------------------------------------------------------

// Kept on globalThis, not in a module-level variable: Next.js may bundle every route
// handler separately, and each bundle would otherwise get its own copy of the store.
const globalStore = globalThis as typeof globalThis & { __ubbCheckins?: Map<string, Checkin> };

function store(): Map<string, Checkin> {
  globalStore.__ubbCheckins ??= new Map();
  return globalStore.__ubbCheckins;
}

function isActive(checkin: Checkin, now: Date): boolean {
  // Expiry is exclusive: a check-in made exactly 2 hours ago no longer counts.
  return new Date(checkin.expiresAt).getTime() > now.getTime();
}

/**
 * The in-memory store. It does not know which rooms exist, so `knownRoom` answers that (the
 * demo rooms, see getCheckinsStore).
 */
export function memoryCheckins(knownRoom: (roomId: string) => Promise<boolean>): CheckinsStore {
  return {
    async add(roomId, now) {
      if (!(await knownRoom(roomId))) return null;
      for (const [id, c] of store()) if (!isActive(c, now)) store().delete(id);
      const checkin: Checkin = {
        id: crypto.randomUUID(),
        roomId,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + CHECKIN_TTL_MS).toISOString(),
      };
      store().set(checkin.id, checkin);
      return checkin;
    },
    async remove(id, now) {
      const checkin = store().get(id);
      if (!checkin) return false;
      store().delete(id);
      return isActive(checkin, now);
    },
    async counts(now, roomId) {
      const result = new Map<string, number>();
      for (const c of store().values()) {
        if ((roomId === undefined || c.roomId === roomId) && isActive(c, now)) {
          result.set(c.roomId, (result.get(c.roomId) ?? 0) + 1);
        }
      }
      return result;
    },
  };
}

// --- Supabase ----------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(what: string, error: { message: string }): never {
  throw new Error(`Supabase: could not ${what}: ${error.message}`);
}

/** The database's timestamps ("2026-12-03 20:17:00.123+00") in the contract's ISO 8601 form. */
function iso(value: string): string {
  return new Date(value).toISOString();
}

export function supabaseCheckins(db: ServerSupabase): CheckinsStore {
  return {
    async add(roomId) {
      const { data, error } = await db.rpc("checkin_room", { p_room_id: roomId });
      // checkin_room raises P0002 "Room not found" for an unknown room.
      if (error?.code === "P0002") return null;
      if (error) fail("check in", error);
      const row = data?.[0];
      if (!row) throw new Error("Supabase: checkin_room returned no row");
      return {
        id: row.id,
        roomId: row.room_id,
        createdAt: iso(row.created_at),
        expiresAt: iso(row.expires_at),
      };
    },

    async remove(id) {
      // Not a uuid = not one of our check-ins; asking the database would only fail on the cast.
      if (!UUID.test(id)) return false;
      const { data, error } = await db.rpc("checkout", { p_checkin_id: id });
      if (error) fail("check out", error);
      return data === true;
    },

    async counts(_now, roomId) {
      // The database counts against its own clock (now()); `_now` is for the in-memory store.
      let query = db
        .from("room_checkin_counts")
        .select("room_id, active_count")
        .gt("active_count", 0);
      if (roomId !== undefined) query = query.eq("room_id", roomId);
      const { data, error } = await query;
      if (error) fail("read room_checkin_counts", error);
      return new Map((data ?? []).map((r) => [r.room_id, r.active_count ?? 0]));
    },
  };
}

// --- which store -------------------------------------------------------------------------------

let override: CheckinsStore | null = null;

/** Tests only: use this store instead of the one chosen by the environment. `null` undoes it. */
export function setCheckinsStore(next: CheckinsStore | null): void {
  override = next;
}

/** Supabase, unless ROOMS_DATA_SOURCE=demo (tests). Never a silent switch to memory. */
export function getCheckinsStore(): CheckinsStore {
  if (override) return override;
  if (process.env.ROOMS_DATA_SOURCE === "demo") {
    return memoryCheckins((roomId) => demoSource.roomExists(roomId));
  }
  return supabaseCheckins(createServerSupabase());
}

// --- what the routes and the server functions call ---------------------------------------------

export async function addCheckin(roomId: string, now: Date): Promise<Checkin | null> {
  return getCheckinsStore().add(roomId, now);
}

export async function removeCheckin(id: string, now: Date): Promise<boolean> {
  return getCheckinsStore().remove(id, now);
}

/** Active check-ins per room, for a whole list in one query. */
export async function activeCheckinCounts(now: Date, roomId?: string): Promise<Map<string, number>> {
  return getCheckinsStore().counts(now, roomId);
}

export async function countActiveCheckins(roomId: string, now: Date): Promise<number> {
  return (await activeCheckinCounts(now, roomId)).get(roomId) ?? 0;
}

/** Tests only: empties the in-memory store. */
export function resetCheckins(): void {
  store().clear();
}
