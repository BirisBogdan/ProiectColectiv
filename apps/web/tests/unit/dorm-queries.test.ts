import { describe, expect, expectTypeOf, it } from "vitest";
import type { MyDorm as MockMyDorm } from "@/features/dorm/mock/types";
import { getMyDorm } from "@/features/dorm/queries/dorm";
import type { MyDorm } from "@/features/dorm/types";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-42: getMyDorm() against a fake Supabase client (no network). The real RLS behind it is
// covered by supabase/tests/dorm_core.test.sql.

type Answer = { data: unknown; error: { message: string } | null };

function fakeClient(answers: { membership: Answer; roommates?: Answer; isAdmin?: Answer }): {
  client: SessionBrowserSupabase;
  calls: string[];
} {
  const calls: string[] = [];
  const query = {
    select: (columns: string) => {
      calls.push(`select ${columns}`);
      return query;
    },
    is: (column: string, value: unknown) => {
      calls.push(`is ${column} ${String(value)}`);
      return query;
    },
    maybeSingle: async () => answers.membership,
  };
  const client = {
    from: (table: string) => {
      calls.push(`from ${table}`);
      return query;
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc ${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      if (name === "my_roommates") return answers.roommates ?? { data: [], error: null };
      if (name === "is_dorm_admin") return answers.isAdmin ?? { data: false, error: null };
      throw new Error(`unexpected rpc ${name}`);
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

const room101 = {
  dorm_rooms: {
    id: "room-101",
    number: "101",
    floor: 1,
    capacity: 4,
    dorms: { id: "dorm-1", slug: "hasdeu-demo", name: "Căminul demo, Hașdeu", campus: "hasdeu" },
  },
};

describe("getMyDorm", () => {
  it("keeps the shape of the frontend mock, so the pages switch without changes", () => {
    expectTypeOf<MyDorm>().toEqualTypeOf<MockMyDorm>();
  });

  it("returns the dorm, the room, the roommates and the admin flag", async () => {
    const { client, calls } = fakeClient({
      membership: { data: room101, error: null },
      roommates: { data: [{ display_name: "ioana.marin" }], error: null },
      isAdmin: { data: false, error: null },
    });

    expect(await getMyDorm(client)).toEqual({
      dorm: { id: "dorm-1", slug: "hasdeu-demo", name: "Căminul demo, Hașdeu", campus: "hasdeu" },
      room: { id: "room-101", number: "101", floor: 1, capacity: 4 },
      roommates: [{ displayName: "ioana.marin" }],
      isDormAdmin: false,
    });
    expect(calls).toContain("from dorm_members");
    expect(calls).toContain("is left_at null");
    expect(calls).toContain('rpc is_dorm_admin {"p_dorm_id":"dorm-1"}');
  });

  it("reports a dorm_admin", async () => {
    const { client } = fakeClient({
      membership: { data: room101, error: null },
      isAdmin: { data: true, error: null },
    });
    expect((await getMyDorm(client))?.isDormAdmin).toBe(true);
  });

  it("returns null for someone who is not a member (or not signed in)", async () => {
    const { client, calls } = fakeClient({ membership: { data: null, error: null } });
    expect(await getMyDorm(client)).toBeNull();
    expect(calls.some((c) => c.startsWith("rpc"))).toBe(false);
  });

  it("throws when Supabase answers with an error, instead of saying 'not a member'", async () => {
    const { client } = fakeClient({ membership: { data: null, error: { message: "boom" } } });
    await expect(getMyDorm(client)).rejects.toThrow("getMyDorm: boom");
  });

  it("throws when my_roommates() fails", async () => {
    const { client } = fakeClient({
      membership: { data: room101, error: null },
      roommates: { data: null, error: { message: "denied" } },
    });
    await expect(getMyDorm(client)).rejects.toThrow("getMyDorm: denied");
  });
});
