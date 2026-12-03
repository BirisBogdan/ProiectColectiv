import { roomPositions } from "../data/floor-plans";
import type { BuildingFloor, BuildingPlan, PlacedRoom } from "../types";
import { listRooms } from "./list-rooms";
import { getRoomsSource } from "./source";

/**
 * The building's rooms grouped by floor (ascending), each room with its grid cell,
 * or null if the building does not exist.
 *
 * Statuses and check-ins come from listRooms, so they are computed in one place only.
 * The rooms come from the database (TODO-31); their cells still come from the hand-written
 * floor-plans.ts (OQ-6), so a room without a cell there is not on the plan.
 */
export async function getBuildingPlan(id: string, now: Date): Promise<BuildingPlan | null> {
  const [buildings, rooms] = await Promise.all([
    getRoomsSource().buildings(),
    listRooms({ buildingId: id }, now),
  ]);
  const building = buildings.find((b) => b.id === id);
  if (!building) return null;

  const byFloor = new Map<number, PlacedRoom[]>();
  for (const room of rooms) {
    // A room without a cell, or whose floor is not known yet, cannot be drawn: it is left out
    // rather than placed at a made-up cell or floor. Every demo room has both
    // (building-plan.test.ts).
    const position = roomPositions[room.id];
    if (!position || room.floor === null) continue;

    const floorRooms = byFloor.get(room.floor) ?? [];
    floorRooms.push({ ...room, ...position });
    byFloor.set(room.floor, floorRooms);
  }

  const floors: BuildingFloor[] = [...byFloor.entries()]
    .sort(([a], [b]) => a - b)
    .map(([floor, floorRooms]) => ({
      floor,
      rooms: floorRooms.sort((a, b) => a.row - b.row || a.col - b.col),
    }));

  return { building, floors };
}
