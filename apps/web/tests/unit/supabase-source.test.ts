import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerSupabase } from "@/lib/supabase/server";
import { getBuildingPlan } from "@/features/rooms/server/get-plan";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { getRoomWeek } from "@/features/rooms/server/get-week";
import { listRooms, listRoomsWithToday } from "@/features/rooms/server/list-rooms";
import { getRoomsSource, setRoomsSource } from "@/features/rooms/server/source";
import { supabaseSource } from "@/features/rooms/server/supabase-source";

// TODO-31: the Supabase side of the rooms source, on a fake client. The SQL behind it
// (rooms_with_status, room_day_entries) is tested by supabase/tests/rooms_public_read.test.sql;
// tests/integration/ runs the whole path against a local Supabase.

const MONDAY = new Date("2026-11-02T10:30:00+02:00");

const ROOM_ROWS = [
  {
    id: "c-510",
    building_id: "fmi-central",
    building_name: "Clădirea Centrală",
    code: "C510",
    floor: 5,
    capacity: 40,
    has_outlets: true,
    has_projector: true,
    status: "occupied",
    until: "16:00",
  },
  {
    // Not checked yet, like the rooms of the real catalog (TODO-28). It has a cell in
    // floor-plans.ts, so only the unknown floor keeps it off the plan.
    id: "s-10",
    building_id: "fsega",
    building_name: "FSEGA",
    code: "S10",
    floor: null,
    capacity: null,
    has_outlets: false,
    has_projector: false,
    status: "free",
    until: null,
  },
  {
    id: "weird",
    building_id: "fsega",
    building_name: "FSEGA",
    code: "W1",
    floor: 1,
    capacity: 10,
    has_outlets: false,
    has_projector: false,
    status: "something-new",
    until: null,
  },
];

const DAY_ROWS = [
  {
    room_id: "c-510",
    day: 1,
    start_time: "10:00",
    end_time: "12:00",
    subject: "Baze de date",
    group_name: "Seminar 212",
    parity: "all",
  },
  {
    room_id: "c-510",
    day: 1,
    start_time: "08:00",
    end_time: "10:00",
    subject: "SDA",
    group_name: "Seminar 211",
    parity: "all",
  },
];

const SCHEDULE_ROWS = [
  {
    room_id: "c-510",
    day: 1,
    start_time: "08:00:00",
    end_time: "10:00:00",
    subject: "SDA",
    group_name: "Seminar 211",
    parity: "all",
  },
  {
    room_id: "c-510",
    day: 4,
    start_time: "12:00:00",
    end_time: "14:00:00",
    subject: "Analiză",
    group_name: "Curs anul 1",
    parity: "even",
  },
];

type Result = { data: unknown; error: { message: string } | null };

/** Just enough of the Supabase client for supabase-source.ts: rpc() and from().select().eq().order().maybeSingle(). */
function fakeClient(opts: { failRpc?: boolean } = {}) {
  const calls: { kind: string; name: string; args?: unknown; eq?: [string, unknown][] }[] = [];

  function rpc(name: string, args: Record<string, unknown>) {
    calls.push({ kind: "rpc", name, args });
    if (opts.failRpc) return Promise.resolve<Result>({ data: null, error: { message: "boom" } });
    const id = args.p_room_id as string | undefined;
    const rows =
      name === "rooms_with_status" ? ROOM_ROWS : name === "room_day_entries" ? DAY_ROWS : [];
    const byRoom = (r: { id?: string; room_id?: string }) =>
      id === undefined || (r.id ?? r.room_id) === id;
    return Promise.resolve<Result>({ data: rows.filter(byRoom), error: null });
  }

  function from(table: string) {
    const call = { kind: "from", name: table, eq: [] as [string, unknown][] };
    calls.push(call);
    const rows = (): Record<string, unknown>[] => {
      const all: Record<string, unknown>[] =
        table === "buildings"
          ? [
              {
                id: "fmi-central",
                name: "Clădirea Centrală",
                faculty: "FMI",
                address: "Str. Kogălniceanu 1",
              },
              { id: "fsega", name: "FSEGA", faculty: "FSEGA", address: "Str. Teodor Mihali 58-60" },
            ]
          : table === "rooms"
            ? ROOM_ROWS.map((r) => ({ id: r.id }))
            : SCHEDULE_ROWS;
      return all.filter((r) => call.eq.every(([col, value]) => r[col] === value));
    };
    const builder = {
      select: () => builder,
      eq: (col: string, value: unknown) => {
        call.eq.push([col, value]);
        return builder;
      },
      order: () => builder,
      maybeSingle: () => Promise.resolve<Result>({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve<Result>({ data: rows(), error: null }).then(resolve, reject),
    };
    return builder;
  }

  return { client: { rpc, from } as unknown as ServerSupabase, calls };
}

afterEach(() => {
  setRoomsSource(null);
  vi.unstubAllEnvs();
});

describe("supabaseSource", () => {
  it("maps rooms_with_status rows to the contract, keeping null floor and capacity", async () => {
    const rows = await supabaseSource(fakeClient().client).roomsWithStatus(MONDAY);
    expect(rows[0]).toEqual({
      id: "c-510",
      buildingId: "fmi-central",
      buildingName: "Clădirea Centrală",
      code: "C510",
      floor: 5,
      capacity: 40,
      hasOutlets: true,
      hasProjector: true,
      status: "occupied",
      until: "16:00",
    });
    expect(rows[1]).toMatchObject({ id: "s-10", floor: null, capacity: null, until: null });
  });

  it("turns a status it does not know into unknown, never free", async () => {
    const rows = await supabaseSource(fakeClient().client).roomsWithStatus(MONDAY);
    expect(rows.find((r) => r.id === "weird")?.status).toBe("unknown");
  });

  it("sends the moment as ISO 8601 and the room id only when asked for one room", async () => {
    const { client, calls } = fakeClient();
    await supabaseSource(client).roomsWithStatus(MONDAY);
    await supabaseSource(client).roomsWithStatus(MONDAY, "c-510");
    expect(calls[0].args).toEqual({ p_at: "2026-11-02T08:30:00.000Z" });
    expect(calls[1].args).toEqual({ p_at: "2026-11-02T08:30:00.000Z", p_room_id: "c-510" });
  });

  it("reads the week from room_schedule with HH:MM times and odd/even as `weeks`", async () => {
    const entries = await supabaseSource(fakeClient().client).weekEntries("c-510");
    expect(entries).toEqual([
      {
        roomId: "c-510",
        day: 1,
        start: "08:00",
        end: "10:00",
        subject: "SDA",
        group: "Seminar 211",
      },
      {
        roomId: "c-510",
        day: 4,
        start: "12:00",
        end: "14:00",
        subject: "Analiză",
        group: "Curs anul 1",
        weeks: "even",
      },
    ]);
  });

  it("knows which rooms exist", async () => {
    const source = supabaseSource(fakeClient().client);
    expect(await source.roomExists("c-510")).toBe(true);
    expect(await source.roomExists("nu-exista")).toBe(false);
  });

  it("throws when Supabase answers with an error, instead of returning no rooms", async () => {
    await expect(
      supabaseSource(fakeClient({ failRpc: true }).client).roomsWithStatus(MONDAY),
    ).rejects.toThrow(/rooms_with_status: boom/);
  });
});

describe("the server functions on the Supabase source", () => {
  it("listRooms: status from the database, null capacity never passes a minimum", async () => {
    setRoomsSource(supabaseSource(fakeClient().client));
    const all = await listRooms({}, MONDAY);
    expect(all.map((r) => [r.id, r.status])).toEqual([
      ["s-10", "free"],
      ["c-510", "occupied"],
      ["weird", "unknown"],
    ]);
    expect((await listRooms({ minCapacity: 1 }, MONDAY)).map((r) => r.id)).toEqual([
      "c-510",
      "weird",
    ]);
  });

  it("listRoomsWithToday: today's classes from one query for every room, sorted", async () => {
    const { client, calls } = fakeClient();
    setRoomsSource(supabaseSource(client));
    const list = await listRoomsWithToday({}, MONDAY);
    expect(list.find((r) => r.id === "c-510")?.today).toEqual([
      { start: "08:00", end: "10:00" },
      { start: "10:00", end: "12:00" },
    ]);
    expect(list.find((r) => r.id === "s-10")?.today).toEqual([]);
    expect(calls.filter((c) => c.name === "room_day_entries")).toHaveLength(1);
  });

  it("getRoomDetail: one room, or null", async () => {
    setRoomsSource(supabaseSource(fakeClient().client));
    const detail = await getRoomDetail("c-510", MONDAY);
    expect(detail?.room).toMatchObject({
      code: "C510",
      status: "occupied",
      until: "16:00",
      activeCheckins: 0,
    });
    expect(detail?.today.map((e) => e.start)).toEqual(["08:00", "10:00"]);
    expect(await getRoomDetail("nu-exista", MONDAY)).toBeNull();
  });

  it("getRoomWeek: seven days with the room's classes", async () => {
    setRoomsSource(supabaseSource(fakeClient().client));
    const week = await getRoomWeek("c-510");
    expect(week?.buildingName).toBe("Clădirea Centrală");
    expect(week?.days.map((d) => d.entries.length)).toEqual([1, 0, 0, 1, 0, 0, 0]);
    expect(await getRoomWeek("nu-exista")).toBeNull();
  });

  it("getBuildingPlan: a room with an unknown floor is not drawn", async () => {
    setRoomsSource(supabaseSource(fakeClient().client));
    const fsega = await getBuildingPlan("fsega", MONDAY);
    expect(fsega?.building.name).toBe("FSEGA");
    expect(fsega?.floors).toEqual([]);
    const central = await getBuildingPlan("fmi-central", MONDAY);
    expect(central?.floors.map((f) => [f.floor, f.rooms.map((r) => r.id)])).toEqual([
      [5, ["c-510"]],
    ]);
    expect(await getBuildingPlan("nu-exista", MONDAY)).toBeNull();
  });
});

describe("getRoomsSource", () => {
  it("never falls back to the demo data when Supabase is not configured", () => {
    vi.stubEnv("ROOMS_DATA_SOURCE", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(() => getRoomsSource()).toThrow(/Supabase is not configured/);
  });
});
