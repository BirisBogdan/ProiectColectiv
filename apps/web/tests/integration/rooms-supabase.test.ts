import { describe, expect, it } from "vitest";
import { isRoomList } from "@/features/rooms/components/RoomList";
import { getBuildingPlan } from "@/features/rooms/server/get-plan";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { getRoomWeek } from "@/features/rooms/server/get-week";
import { listRoomsWithToday } from "@/features/rooms/server/list-rooms";
import { getRoomsSource } from "@/features/rooms/server/source";

// TODO-31: the whole path, server function -> supabase-js -> PostgREST -> SQL, on a local
// Supabase with the demo seed (supabase/seed.sql). Run `pnpm dlx supabase db reset` first.
// 2026-11-02 is a Monday in teaching week 6 (even); Romania is on UTC+2 then.

const MONDAY = new Date("2026-11-02T10:30:00+02:00");

describe("rooms read from the local Supabase", () => {
  it("lists the seeded rooms in the shape the frontend checks", async () => {
    const list = await listRoomsWithToday({}, MONDAY);
    expect(list.map((r) => r.id).sort()).toEqual([
      "2-i",
      "5-i",
      "a-101",
      "c-510",
      "c-512",
      "gamma",
      "l-001",
      "s-10",
      "s-12",
    ]);
    expect(isRoomList(JSON.parse(JSON.stringify(list)))).toBe(true);
  });

  it("takes the status from room_status: c-510 is occupied until 16:00 on Monday morning", async () => {
    const list = await listRoomsWithToday({}, MONDAY);
    const c510 = list.find((r) => r.id === "c-510");
    expect(c510).toMatchObject({
      status: "occupied",
      until: "16:00",
      buildingName: "Clădirea Centrală",
    });
    expect(c510?.today).toEqual([
      { start: "08:00", end: "10:00" },
      { start: "10:00", end: "12:00" },
      { start: "12:00", end: "14:00" },
      { start: "14:00", end: "16:00" },
    ]);
  });

  it("applies the filters on the database rows", async () => {
    const list = await listRoomsWithToday({ buildingId: "fsega", projector: true }, MONDAY);
    expect(list.map((r) => r.id).sort()).toEqual(["a-101", "s-12"]);
  });

  it("gives the detail of a room, or null", async () => {
    const detail = await getRoomDetail("c-512", MONDAY);
    expect(detail?.room).toMatchObject({ code: "C512", status: "occupied", until: "12:00" });
    expect(detail?.today.map((e) => e.subject)).toEqual(["Baze de date", "Sisteme de operare"]);
    expect(await getRoomDetail("nu-exista", MONDAY)).toBeNull();
  });

  it("gives the week, with the even-week class marked", async () => {
    const week = await getRoomWeek("gamma");
    const thursday = week?.days.find((d) => d.day === 4);
    expect(thursday?.entries.map((e) => [e.start, e.weeks ?? "all"])).toEqual([
      ["08:00", "all"],
      ["12:00", "even"],
    ]);
  });

  it("knows every room is unknown on 24 December (holiday)", async () => {
    const list = await listRoomsWithToday({}, new Date("2026-12-24T12:00:00+02:00"));
    expect(list.every((r) => r.status === "unknown" && r.today.length === 0)).toBe(true);
  });

  it("draws the plan from the database rooms and the hand-written cells", async () => {
    const plan = await getBuildingPlan("fmi-central", MONDAY);
    expect(plan?.floors.map((f) => f.floor)).toEqual([0, 1, 5]);
  });

  it("reads the buildings and checks that a room exists", async () => {
    const source = getRoomsSource();
    expect((await source.buildings()).map((b) => b.id)).toEqual(["fmi-central", "fsega"]);
    expect(await source.roomExists("c-510")).toBe(true);
    expect(await source.roomExists("nu-exista")).toBe(false);
  });
});
