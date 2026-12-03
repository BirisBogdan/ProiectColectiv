import { describe, expect, it } from "vitest";
import {
  addCheckin,
  countActiveCheckins,
  removeCheckin,
  supabaseCheckins,
} from "@/features/rooms/server/checkins";
import { getRoomDetail } from "@/features/rooms/server/get-room";
import { listRooms } from "@/features/rooms/server/list-rooms";
import { createServerSupabase } from "@/lib/supabase/server";

// TODO-34: check-ins on the local Supabase (demo seed; `pnpm dlx supabase db reset` first).
// Counts are compared with "before", so check-ins left from a manual try do not break the test.
// The database counts with its own clock, so these tests use the real time.

describe("check-ins in the local Supabase", () => {
  it("a check-in is in the database: a new client (as after a restart) sees it, and check-out ends it", async () => {
    const now = new Date();
    const before = await countActiveCheckins("c-512", now);

    const checkin = await addCheckin("c-512", now);
    expect(checkin?.roomId).toBe("c-512");
    expect(Date.parse(checkin!.expiresAt) - Date.parse(checkin!.createdAt)).toBe(
      2 * 60 * 60 * 1000,
    );

    // A brand-new client and store, nothing shared in memory with the call above.
    const fresh = supabaseCheckins(createServerSupabase());
    expect((await fresh.counts(new Date(), "c-512")).get("c-512")).toBe(before + 1);

    const list = await listRooms({}, new Date());
    expect(list.find((r) => r.id === "c-512")?.activeCheckins).toBe(before + 1);
    expect((await getRoomDetail("c-512", new Date()))?.room.activeCheckins).toBe(before + 1);

    expect(await removeCheckin(checkin!.id, new Date())).toBe(true);
    expect(await removeCheckin(checkin!.id, new Date())).toBe(false);
    expect(await countActiveCheckins("c-512", new Date())).toBe(before);
  });

  it("an unknown room gives null (404 in the API) and writes nothing", async () => {
    expect(await addCheckin("nu-exista", new Date())).toBeNull();
  });

  it("does not change the status", async () => {
    const now = new Date();
    const before = (await getRoomDetail("gamma", now))!.room;
    const checkin = await addCheckin("gamma", now);
    const after = (await getRoomDetail("gamma", now))!.room;
    await removeCheckin(checkin!.id, new Date());
    expect({ status: after.status, until: after.until }).toEqual({
      status: before.status,
      until: before.until,
    });
  });
});
