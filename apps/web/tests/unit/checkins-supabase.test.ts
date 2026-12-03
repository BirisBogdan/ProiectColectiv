import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/checkins/[id]/route";
import { POST } from "@/app/api/rooms/[id]/checkins/route";
import {
  activeCheckinCounts,
  getCheckinsStore,
  setCheckinsStore,
  supabaseCheckins,
} from "@/features/rooms/server/checkins";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { listRooms } from "@/features/rooms/server/list-rooms";
import type { ServerSupabase } from "@/lib/supabase/server";

// TODO-34: check-ins on Supabase, with a fake client. The SQL behind it (checkin_room, checkout,
// room_checkin_counts) is tested by supabase/tests/room_checkins.test.sql and
// checkin_counts_public.test.sql; tests/integration/ runs it against a local Supabase.

const NOW = new Date("2026-11-02T10:30:00Z");
const ID = "0b9c6a52-6b0e-4f3b-9d5c-1f2e3a4b5c6d";

type Result = { data: unknown; error: { message: string; code?: string } | null };

function fakeClient(counts: { room_id: string; active_count: number }[] = []) {
  const calls: { name: string; args?: unknown; filters?: string[] }[] = [];

  function rpc(name: string, args: Record<string, unknown>): Promise<Result> {
    calls.push({ name, args });
    if (name === "checkin_room") {
      if (args.p_room_id === "nu-exista") {
        return Promise.resolve({ data: null, error: { message: "Room not found", code: "P0002" } });
      }
      if (args.p_room_id === "broken") {
        return Promise.resolve({
          data: null,
          error: { message: "connection lost", code: "08006" },
        });
      }
      return Promise.resolve({
        data: [
          {
            id: ID,
            room_id: args.p_room_id,
            created_at: "2026-11-02 10:30:00.123456+00",
            expires_at: "2026-11-02 12:30:00.123456+00",
          },
        ],
        error: null,
      });
    }
    if (name === "checkout")
      return Promise.resolve({ data: args.p_checkin_id === ID, error: null });
    return Promise.resolve({ data: null, error: { message: `unknown rpc ${name}` } });
  }

  function from(table: string) {
    const call = { name: table, filters: [] as string[] };
    calls.push(call);
    const builder = {
      select: () => builder,
      gt: (col: string, value: number) => {
        call.filters.push(`${col}>${value}`);
        return builder;
      },
      eq: (col: string, value: string) => {
        call.filters.push(`${col}=${value}`);
        return builder;
      },
      then: (resolve: (r: Result) => unknown) => {
        const room = call.filters.find((f) => f.startsWith("room_id="))?.slice("room_id=".length);
        const rows = counts.filter(
          (r) => r.active_count > 0 && (room === undefined || r.room_id === room),
        );
        return Promise.resolve<Result>({ data: rows, error: null }).then(resolve);
      },
    };
    return builder;
  }

  return { client: { rpc, from } as unknown as ServerSupabase, calls };
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

afterEach(() => {
  setCheckinsStore(null);
  vi.unstubAllEnvs();
});

describe("supabaseCheckins", () => {
  it("checks in through checkin_room and returns the contract's Checkin, times in ISO 8601", async () => {
    const { client, calls } = fakeClient();
    const checkin = await supabaseCheckins(client).add("c-510", NOW);
    expect(checkin).toEqual({
      id: ID,
      roomId: "c-510",
      createdAt: "2026-11-02T10:30:00.123Z",
      expiresAt: "2026-11-02T12:30:00.123Z",
    });
    expect(calls[0]).toEqual({ name: "checkin_room", args: { p_room_id: "c-510" } });
  });

  it("returns null for an unknown room (P0002), and throws on any other error", async () => {
    const store = supabaseCheckins(fakeClient().client);
    expect(await store.add("nu-exista", NOW)).toBeNull();
    await expect(store.add("broken", NOW)).rejects.toThrow(/could not check in: connection lost/);
  });

  it("checks out through checkout; an id that is not a uuid never reaches the database", async () => {
    const { client, calls } = fakeClient();
    const store = supabaseCheckins(client);
    expect(await store.remove(ID, NOW)).toBe(true);
    expect(await store.remove("0b9c6a52-0000-4000-8000-000000000000", NOW)).toBe(false);
    expect(await store.remove("nu-exista", NOW)).toBe(false);
    expect(calls.filter((c) => c.name === "checkout")).toHaveLength(2);
  });

  it("reads the counts from room_checkin_counts, only rooms with people, one room on request", async () => {
    const { client, calls } = fakeClient([
      { room_id: "c-510", active_count: 2 },
      { room_id: "c-512", active_count: 0 },
      { room_id: "gamma", active_count: 1 },
    ]);
    const store = supabaseCheckins(client);
    expect(Object.fromEntries(await store.counts(NOW))).toEqual({ "c-510": 2, gamma: 1 });
    expect(Object.fromEntries(await store.counts(NOW, "gamma"))).toEqual({ gamma: 1 });
    expect(calls.map((c) => [c.name, c.filters])).toEqual([
      ["room_checkin_counts", ["active_count>0"]],
      ["room_checkin_counts", ["active_count>0", "room_id=gamma"]],
    ]);
  });
});

describe("the routes and the server functions on the Supabase store", () => {
  it("POST: 201 with the check-in, 404 for an unknown room", async () => {
    setCheckinsStore(supabaseCheckins(fakeClient().client));
    const ok = await POST(
      new Request("http://localhost/api/rooms/c-510/checkins", { method: "POST" }),
      params("c-510"),
    );
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { id: string }).id).toBe(ID);

    const missing = await POST(
      new Request("http://localhost/api/rooms/nu-exista/checkins", { method: "POST" }),
      params("nu-exista"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Room not found" });
  });

  it("DELETE: 204, then 404 for an id the database does not know", async () => {
    setCheckinsStore(supabaseCheckins(fakeClient().client));
    const ok = await DELETE(
      new Request(`http://localhost/api/checkins/${ID}`, { method: "DELETE" }),
      params(ID),
    );
    expect(ok.status).toBe(204);
    const missing = await DELETE(
      new Request("http://localhost/api/checkins/x", { method: "DELETE" }),
      params("x"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Check-in not found" });
  });

  it("listRooms reads every count in one query; getRoomDetail asks for its room only", async () => {
    const { client, calls } = fakeClient([{ room_id: "c-510", active_count: 3 }]);
    setCheckinsStore(supabaseCheckins(client));

    const list = await listRooms({}, NOW);
    expect(list.find((r) => r.id === "c-510")?.activeCheckins).toBe(3);
    expect(list.filter((r) => r.id !== "c-510").every((r) => r.activeCheckins === 0)).toBe(true);
    expect(calls.filter((c) => c.name === "room_checkin_counts")).toHaveLength(1);

    expect((await getRoomDetail("c-510", NOW))?.room.activeCheckins).toBe(3);
    expect(calls.at(-1)?.filters).toContain("room_id=c-510");
  });

  it("check-ins never change status or until", async () => {
    setCheckinsStore(supabaseCheckins(fakeClient([]).client));
    const before = (await getRoomDetail("c-510", NOW))!.room;
    setCheckinsStore(supabaseCheckins(fakeClient([{ room_id: "c-510", active_count: 5 }]).client));
    const after = (await getRoomDetail("c-510", NOW))!.room;
    expect(after.activeCheckins).toBe(5);
    expect({ status: after.status, until: after.until }).toEqual({
      status: before.status,
      until: before.until,
    });
  });
});

describe("getCheckinsStore", () => {
  it("never falls back to the in-memory store when Supabase is not configured", async () => {
    vi.stubEnv("ROOMS_DATA_SOURCE", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(() => getCheckinsStore()).toThrow(/Supabase is not configured/);
    await expect(activeCheckinCounts(NOW)).rejects.toThrow(/Supabase is not configured/);
  });
});
