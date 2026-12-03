import type { RoomDetail } from "../types";
import { countActiveCheckins } from "./checkins";
import { recentReportsFor } from "./reports";
import { getRoomsSource } from "./source";

/** The room, its current status and today's classes, or null if the room does not exist. */
export async function getRoomDetail(id: string, now: Date): Promise<RoomDetail | null> {
  const source = getRoomsSource();
  const [rows, today] = await Promise.all([
    source.roomsWithStatus(now, id),
    source.entriesOn(now, id),
  ]);
  const room = rows[0];
  if (!room) return null;

  return {
    room: {
      ...room,
      activeCheckins: countActiveCheckins(room.id, now),
      recentReports: recentReportsFor(room.id, now),
    },
    today: today.slice().sort((a, b) => a.start.localeCompare(b.start)),
  };
}
