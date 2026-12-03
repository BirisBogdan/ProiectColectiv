import type { RoomListItem, RoomStatus, RoomWithStatus, TimeRange } from "../types";
import { activeCheckinCounts } from "./checkins";
import { recentReportsFor } from "./reports";
import { isFreeFor } from "./free-for";
import { getRoomsSource } from "./source";

export interface RoomFilters {
  buildingId?: string;
  minCapacity?: number;
  outlets?: boolean;
  projector?: boolean;
  freeOnly?: boolean;
  minFreeHours?: number;
}

const STATUS_ORDER: Record<RoomStatus, number> = {
  free: 0,
  occupied: 1,
  unknown: 2,
};

/**
 * Lists rooms enriched with their building name and current status,
 * filtered by the given criteria and sorted by status (free -> occupied -> unknown)
 * then alphabetically by room code.
 *
 * Rooms and status come from the rooms source (Supabase, TODO-31); check-ins from
 * room_checkin_counts, in one query for the whole list (TODO-34). Reports are still the
 * in-memory store of reports.ts.
 */
export async function listRooms(filters: RoomFilters, now: Date): Promise<RoomWithStatus[]> {
  const [rows, checkins] = await Promise.all([
    getRoomsSource().roomsWithStatus(now),
    activeCheckinCounts(now),
  ]);

  return rows
    .map((room): RoomWithStatus => ({
      ...room,
      activeCheckins: checkins.get(room.id) ?? 0,
      recentReports: recentReportsFor(room.id, now),
    }))
    .filter((room) => {
      if (filters.buildingId && room.buildingId !== filters.buildingId) {
        return false;
      }
      // A room whose capacity is not checked yet (null) never passes a minimum: we do not
      // promise seats we have not counted.
      if (
        filters.minCapacity !== undefined &&
        (room.capacity === null || room.capacity < filters.minCapacity)
      ) {
        return false;
      }
      if (filters.outlets && !room.hasOutlets) {
        return false;
      }
      if (filters.projector && !room.hasProjector) {
        return false;
      }
      if (filters.freeOnly && room.status !== "free") {
        return false;
      }
      if (filters.minFreeHours !== undefined && !isFreeFor(room, filters.minFreeHours, now)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (statusDiff !== 0) {
        return statusDiff;
      }
      return a.code.localeCompare(b.code);
    });
}

/** listRooms plus each room's classes today (start and end only), for the list's day strip. */
export async function listRoomsWithToday(filters: RoomFilters, now: Date): Promise<RoomListItem[]> {
  // One query for every room's classes today, not one per room.
  const [rooms, entries] = await Promise.all([
    listRooms(filters, now),
    getRoomsSource().entriesOn(now),
  ]);
  const byRoom = new Map<string, TimeRange[]>();
  for (const { roomId, start, end } of entries) {
    const list = byRoom.get(roomId) ?? [];
    list.push({ start, end });
    byRoom.set(roomId, list);
  }
  return rooms.map((room) => ({
    ...room,
    today: (byRoom.get(room.id) ?? []).sort((a, b) => a.start.localeCompare(b.start)),
  }));
}
