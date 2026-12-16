import { buildings } from "../data/buildings";
import { rooms } from "../data/rooms";
import { scheduleEntries } from "../data/schedule";
import { entriesToday } from "./calendar";
import type { RoomRow, RoomsSource } from "./source";
import { computeStatus } from "./status";

// The demo data of features/rooms/data/ behind the same interface as Supabase (TODO-31).
// Used only by the unit tests and the end-to-end tests (ROOMS_DATA_SOURCE=demo), which run
// without a database. Status comes from computeStatus, the TypeScript twin of the SQL function
// room_status: the pgTAP tests check that both give the same answers. The approved request of
// data/schedule.ts (TODO-71) is an entry like the others, so every function below includes it.

function rowsAt(now: Date): RoomRow[] {
  const names = new Map(buildings.map((b) => [b.id, b.name]));
  return rooms.map((room) => ({
    ...room,
    buildingName: names.get(room.buildingId) ?? "",
    ...computeStatus(room.id, scheduleEntries, now),
  }));
}

export const demoSource: RoomsSource = {
  async buildings() {
    return buildings;
  },
  async roomsWithStatus(now, roomId) {
    const all = rowsAt(now);
    return roomId === undefined ? all : all.filter((r) => r.id === roomId);
  },
  async entriesOn(now, roomId) {
    const ids = roomId === undefined ? rooms.map((r) => r.id) : [roomId];
    return ids.flatMap((id) => entriesToday(id, scheduleEntries, now));
  },
  async weekEntries(roomId) {
    return scheduleEntries.filter((e) => e.roomId === roomId);
  },
  async roomExists(roomId) {
    return rooms.some((r) => r.id === roomId);
  },
};
