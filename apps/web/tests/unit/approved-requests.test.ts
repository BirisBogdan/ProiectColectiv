import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getWeek } from "@/app/api/rooms/[id]/week/route";
import { scheduleEntries } from "@/features/rooms/data/schedule";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { getRoomWeek } from "@/features/rooms/server/get-week";
import { listRooms, listRoomsWithToday } from "@/features/rooms/server/list-rooms";
import { computeStatus } from "@/features/rooms/server/status";
import type { ScheduleEntry } from "@/features/rooms/types";

// TODO-71: an approved room request occupies the room, on the demo source: c-512 on Thursday
// 16:00-18:00 (data/schedule.ts), a day without classes there. The SQL twin is tested in
// supabase/tests/room_status.test.sql.

// 2026-11-05 is a Thursday in a teaching week; Romania is on winter time (UTC+2) then.
const thursday = (hhmm: string) => new Date(`2026-11-05T${hhmm}:00+02:00`);
/** A Thursday in the holidays. */
const christmasEve = (hhmm: string) => new Date(`2026-12-24T${hhmm}:00+02:00`);

const RESERVED: ScheduleEntry = {
  roomId: "c-512",
  day: 4,
  start: "16:00",
  end: "18:00",
  subject: "Rezervată",
  group: "",
  kind: "approved_request",
};

async function statusOf(roomId: string, now: Date) {
  const room = (await listRooms({}, now)).find((r) => r.id === roomId);
  return { status: room?.status, until: room?.until };
}

describe("an approved request on the demo source", () => {
  it("occupies the room in its interval only", async () => {
    expect(await statusOf("c-512", thursday("15:00"))).toEqual({ status: "free", until: "16:00" });
    expect(await statusOf("c-512", thursday("16:00"))).toEqual({
      status: "occupied",
      until: "18:00",
    });
    expect(await statusOf("c-512", thursday("18:00"))).toEqual({ status: "free", until: null });
  });

  it("is respected by the filter for rooms free for at least N hours", async () => {
    const freeFor = async (hours: number, hhmm: string) =>
      (await listRooms({ minFreeHours: hours }, thursday(hhmm))).some((r) => r.id === "c-512");
    expect(await freeFor(2, "14:00")).toBe(true); // exactly two hours until 16:00
    expect(await freeFor(2, "14:30")).toBe(false);
    expect(await freeFor(1, "16:30")).toBe(false);
    expect(await freeFor(2, "18:00")).toBe(true);
  });

  it("is in today's entries, in the list's day strip and in the week", async () => {
    expect((await getRoomDetail("c-512", thursday("10:00")))?.today).toEqual([RESERVED]);
    const list = await listRoomsWithToday({}, thursday("10:00"));
    expect(list.find((r) => r.id === "c-512")?.today).toEqual([{ start: "16:00", end: "18:00" }]);
    const day = (await getRoomWeek("c-512", thursday("10:00")))?.days[3];
    expect(day?.entries).toEqual([RESERVED]);
    expect(day?.freeSlots).toEqual([
      { start: "08:00", end: "16:00" },
      { start: "18:00", end: "20:00" },
    ]);
  });

  it("gives the public only the interval and the label", async () => {
    const response = await getWeek(new NextRequest("http://localhost:3000/api/rooms/c-512/week"), {
      params: Promise.resolve({ id: "c-512" }),
    });
    const week = (await response.json()) as { days: { entries: ScheduleEntry[] }[] };
    expect(week.days[3].entries).toEqual([RESERVED]);
  });

  it("occupies the room in the holidays too; otherwise the room stays unknown, never free", async () => {
    expect(await statusOf("c-512", christmasEve("16:30"))).toEqual({
      status: "occupied",
      until: "18:00",
    });
    expect(await statusOf("c-512", christmasEve("15:00"))).toEqual({
      status: "unknown",
      until: null,
    });
  });
});

describe("computeStatus with an approved request", () => {
  it("joins a class and the approved request right after it", () => {
    const entries: ScheduleEntry[] = [
      { ...RESERVED, start: "14:00", end: "16:00", subject: "SO", group: "222", kind: undefined },
      RESERVED,
    ];
    expect(computeStatus("c-512", entries, thursday("14:30"))).toEqual({
      status: "occupied",
      until: "18:00",
    });
  });

  it("treats every demo entry without `kind` as a class", () => {
    expect(scheduleEntries.filter((e) => e.kind !== undefined)).toEqual([RESERVED]);
  });
});
