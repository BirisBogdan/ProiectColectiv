import { describe, expect, expectTypeOf, it } from "vitest";
import * as mockAnnouncements from "@/features/dorm/mock/announcements";
import * as mockDorm from "@/features/dorm/mock/dorm";
import * as mockInvites from "@/features/dorm/mock/invites";
import * as mockLaundry from "@/features/dorm/mock/laundry";
import * as mockReports from "@/features/dorm/mock/reports";
import * as announcements from "@/features/dorm/queries/announcements";
import { dormError, knownOrThrow } from "@/features/dorm/queries/errors";
import { formatLei, getRoomBalances } from "@/features/dorm/queries/expenses";
import * as invites from "@/features/dorm/queries/invites";
import * as laundry from "@/features/dorm/queries/laundry";
import { getLoanBoard, offerToLend } from "@/features/dorm/queries/loans";
import * as reports from "@/features/dorm/queries/reports";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-43, 44, 46, 48, 49, 50: the typed wrappers in features/dorm/queries/, against a fake
// Supabase client (no network). The rules themselves are tested in supabase/tests/*.test.sql.

type Answer = { data: unknown; error: { code?: string; message: string } | null };
const ok = (data: unknown): Answer => ({ data, error: null });
const raised = (key: string): Answer => ({ data: null, error: { code: "P0001", message: key } });

/** A fake client: rpc answers by function name, table reads by table name, storage uploads. */
function fakeClient(options: {
  rpc?: Record<string, Answer | ((args: unknown) => Answer)>;
  tables?: Record<string, Answer>;
  upload?: Answer;
  userId?: string;
}) {
  const calls: string[] = [];
  const query = (table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "is", "gt", "or", "order"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push(`${table}.${method} ${JSON.stringify(args)}`);
        return builder;
      };
    }
    const answer = options.tables?.[table] ?? ok([]);
    builder.maybeSingle = async () => answer;
    builder.then = (resolve: (value: Answer) => unknown) => resolve(answer);
    return builder;
  };
  const client = {
    rpc: async (name: string, args?: unknown) => {
      calls.push(`rpc ${name} ${JSON.stringify(args ?? {})}`);
      const answer = options.rpc?.[name];
      if (!answer) throw new Error(`unexpected rpc ${name}`);
      return typeof answer === "function" ? answer(args) : answer;
    },
    from: (table: string) => {
      calls.push(`from ${table}`);
      return query(table);
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => {
          calls.push(`upload ${bucket}/${path}`);
          return options.upload ?? ok({ path });
        },
      }),
    },
    auth: {
      getClaims: async () => ({
        data: options.userId ? { claims: { sub: options.userId } } : null,
        error: null,
      }),
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

describe("the real functions are drop-in replacements for the mocks", () => {
  it("return the same types, so features/dorm/backend.ts can switch line by line", () => {
    expectTypeOf<ReturnType<typeof invites.createInvite>>().toEqualTypeOf<
      ReturnType<typeof mockInvites.createInvite>
    >();
    expectTypeOf<ReturnType<typeof invites.redeemInvite>>().toEqualTypeOf<
      ReturnType<typeof mockInvites.redeemInvite>
    >();
    expectTypeOf<ReturnType<typeof invites.leaveDormRoom>>().toEqualTypeOf<
      ReturnType<typeof mockDorm.leaveDormRoom>
    >();
    expectTypeOf<ReturnType<typeof laundry.getLaundryDay>>().toEqualTypeOf<
      ReturnType<typeof mockLaundry.getLaundryDay>
    >();
    expectTypeOf<ReturnType<typeof laundry.bookSlot>>().toEqualTypeOf<
      ReturnType<typeof mockLaundry.bookSlot>
    >();
    expectTypeOf<ReturnType<typeof laundry.cancelBooking>>().toEqualTypeOf<
      ReturnType<typeof mockLaundry.cancelBooking>
    >();
    expectTypeOf<ReturnType<typeof laundry.getMyBookings>>().toEqualTypeOf<
      ReturnType<typeof mockLaundry.getMyBookings>
    >();
    expectTypeOf<ReturnType<typeof reports.createReport>>().toEqualTypeOf<
      ReturnType<typeof mockReports.createReport>
    >();
    expectTypeOf<ReturnType<typeof reports.attachReportPhoto>>().toEqualTypeOf<
      ReturnType<typeof mockReports.attachReportPhoto>
    >();
    expectTypeOf<ReturnType<typeof reports.getMyReports>>().toEqualTypeOf<
      ReturnType<typeof mockReports.getMyReports>
    >();
    expectTypeOf<ReturnType<typeof reports.getDormReports>>().toEqualTypeOf<
      ReturnType<typeof mockReports.getDormReports>
    >();
    expectTypeOf<ReturnType<typeof reports.setReportStatus>>().toEqualTypeOf<
      ReturnType<typeof mockReports.setReportStatus>
    >();
    expectTypeOf<ReturnType<typeof announcements.getDormAnnouncements>>().toEqualTypeOf<
      ReturnType<typeof mockAnnouncements.getDormAnnouncements>
    >();
    expectTypeOf<ReturnType<typeof announcements.countTodayAnnouncements>>().toEqualTypeOf<
      ReturnType<typeof mockAnnouncements.countTodayAnnouncements>
    >();
    expectTypeOf<ReturnType<typeof announcements.postAnnouncement>>().toEqualTypeOf<
      ReturnType<typeof mockAnnouncements.postAnnouncement>
    >();
    expectTypeOf<ReturnType<typeof announcements.deleteAnnouncement>>().toEqualTypeOf<
      ReturnType<typeof mockAnnouncements.deleteAnnouncement>
    >();
  });

  it("take the same first arguments as the pages pass them", () => {
    expectTypeOf(invites.redeemInvite).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(laundry.getLaundryDay).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(laundry.bookSlot).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(laundry.bookSlot).parameter(1).toEqualTypeOf<string>();
    expectTypeOf(reports.setReportStatus).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(announcements.getDormAnnouncements).parameter(0).toEqualTypeOf<boolean>();
  });
});

describe("dormError", () => {
  it("passes through a key the database raised (P0001)", () => {
    expect(dormError({ code: "P0001", message: "slot_taken" }, ["slot_taken"] as const)).toBe(
      "slot_taken",
    );
  });

  it("is 'failed' for an unknown key, another code, or a network error", () => {
    expect(dormError({ code: "P0001", message: "boom" }, ["slot_taken"] as const)).toBe("failed");
    expect(dormError({ code: "42501", message: "slot_taken" }, ["slot_taken"] as const)).toBe(
      "failed",
    );
    expect(dormError({ message: "fetch failed" }, ["slot_taken"] as const)).toBe("failed");
  });

  it("knownOrThrow throws for anything it does not know", () => {
    expect(() => knownOrThrow({ message: "fetch failed" }, ["not_member"] as const, "x")).toThrow(
      "x: fetch failed",
    );
  });
});

describe("invites (TODO-43)", () => {
  it("creates a code for the caller's own room when no room is given", async () => {
    const { client, calls } = fakeClient({
      rpc: {
        create_dorm_invite: ok([
          { code: "ABCD2345", expires_at: "2026-12-11T10:00:00Z", max_uses: 2, uses: 0 },
        ]),
      },
    });
    expect(await invites.createInvite(null, client)).toEqual({
      ok: true,
      data: { code: "ABCD2345", expiresAt: "2026-12-11T10:00:00Z", maxUses: 2, uses: 0 },
    });
    expect(calls).toContain("rpc create_dorm_invite {}");
  });

  it("returns each redeem error as a typed key", async () => {
    for (const key of [
      "invalid_code",
      "expired",
      "revoked",
      "used_up",
      "room_full",
      "already_member",
    ]) {
      const { client } = fakeClient({ rpc: { redeem_dorm_invite: raised(key) } });
      expect(await invites.redeemInvite("X", client)).toEqual({ ok: false, error: key });
    }
  });

  it("returns the room on a successful redeem", async () => {
    const { client } = fakeClient({ rpc: { redeem_dorm_invite: ok("room-102") } });
    expect(await invites.redeemInvite(" demo2026 ", client)).toEqual({
      ok: true,
      data: { roomId: "room-102" },
    });
  });

  it("leaveDormRoom: not_member is a result, anything else throws (the page catches)", async () => {
    const notMember = fakeClient({ rpc: { leave_dorm_room: raised("not_member") } });
    expect(await invites.leaveDormRoom(notMember.client)).toEqual({
      ok: false,
      error: "not_member",
    });
    const broken = fakeClient({
      rpc: { leave_dorm_room: { data: null, error: { message: "down" } } },
    });
    await expect(invites.leaveDormRoom(broken.client)).rejects.toThrow("leaveDormRoom: down");
  });
});

describe("laundry (TODO-44)", () => {
  const row = (
    machine: string,
    startsAt: string,
    state: string,
    bookingId: string | null = null,
  ) => ({
    machine_id: machine,
    machine_label: `Mașina ${machine}`,
    machine_kind: "washer",
    machine_status: "working",
    possibly_broken: false,
    starts_at: startsAt,
    ends_at: startsAt.replace("05:00", "06:30"),
    state,
    booking_id: bookingId,
  });

  it("groups the rows of laundry_day by machine, in order, with a booking id only on 'mine'", () => {
    const days = laundry.groupLaundryDay([
      row("1", "2026-12-07T05:00:00Z", "mine", "b-1"),
      row("1", "2026-12-07T06:30:00Z", "booked"),
      row("2", "2026-12-07T05:00:00Z", "free"),
    ]);
    expect(days.map((d) => d.machine.id)).toEqual(["1", "2"]);
    expect(days[0].slots).toEqual([
      {
        startsAt: "2026-12-07T05:00:00Z",
        endsAt: "2026-12-07T06:30:00Z",
        state: "mine",
        bookingId: "b-1",
      },
      { startsAt: "2026-12-07T06:30:00Z", endsAt: "2026-12-07T06:30:00Z", state: "booked" },
    ]);
    expect(days[1].machine).toEqual({
      id: "2",
      label: "Mașina 2",
      kind: "washer",
      status: "working",
    });
  });

  it("getLaundryDay is not_member without a dorm, and asks for the caller's dorm", async () => {
    const none = fakeClient({ rpc: { my_dorm_id: ok(null) } });
    expect(await laundry.getLaundryDay("2026-12-07", none.client)).toEqual({
      ok: false,
      error: "not_member",
    });
    const member = fakeClient({ rpc: { my_dorm_id: ok("dorm-1"), laundry_day: ok([]) } });
    expect(await laundry.getLaundryDay("2026-12-07", member.client)).toEqual({
      ok: true,
      data: [],
    });
    expect(member.calls).toContain('rpc laundry_day {"p_dorm_id":"dorm-1","p_date":"2026-12-07"}');
  });

  it("bookSlot returns slot_taken when someone was faster", async () => {
    const { client } = fakeClient({ rpc: { book_laundry_slot: raised("slot_taken") } });
    expect(await laundry.bookSlot("m-1", "2026-12-07T05:00:00Z", client)).toEqual({
      ok: false,
      error: "slot_taken",
    });
  });

  it("getMyBookings keeps the machine_out_of_order reason and nothing else", async () => {
    const { client, calls } = fakeClient({
      tables: {
        laundry_bookings: ok([
          {
            id: "b-1",
            machine_id: "m-1",
            starts_at: "2026-12-07T05:00:00Z",
            ends_at: "2026-12-07T06:30:00Z",
            status: "cancelled",
            cancel_reason: "machine_out_of_order",
            laundry_machines: { label: "Mașina 1, parter" },
          },
        ]),
      },
    });
    const [booking] = await laundry.getMyBookings(new Date("2026-12-06T10:00:00Z"), client);
    expect(booking).toMatchObject({
      machineLabel: "Mașina 1, parter",
      cancelReason: "machine_out_of_order",
    });
    expect(calls).toContain('laundry_bookings.gt ["ends_at","2026-12-06T10:00:00.000Z"]');
  });
});

describe("maintenance reports (TODO-46)", () => {
  const created = {
    id: "r-1",
    category: "plumbing",
    description: "Curge robinetul.",
    location: null,
    room_number: "101",
    photo_path: null,
    status: "sent",
    created_at: "2026-12-04T10:00:00Z",
    status_changed_at: "2026-12-04T10:00:00Z",
  };
  const input = {
    category: "plumbing" as const,
    description: "Curge robinetul.",
    inMyRoom: true,
    location: null,
  };

  it("creates the report, uploads the photo at {dorm_id}/{report_id}.jpg and attaches it", async () => {
    const { client, calls } = fakeClient({
      rpc: { create_maintenance_report: ok([created]), attach_report_photo: ok(null) },
      tables: { maintenance_reports: ok({ dorm_id: "dorm-1" }) },
    });
    const photo = new Blob(["x"], { type: "image/jpeg" });
    const result = await reports.createReport(input, photo, client);
    expect(result).toMatchObject({
      ok: true,
      data: {
        report: { id: "r-1", roomNumber: "101", photoPath: "dorm-1/r-1.jpg" },
        photoError: null,
      },
    });
    expect(calls).toContain("upload maintenance-photos/dorm-1/r-1.jpg");
    expect(calls).toContain(
      'rpc attach_report_photo {"p_report_id":"r-1","p_path":"dorm-1/r-1.jpg"}',
    );
  });

  it("keeps the report when the photo fails, and says so", async () => {
    const { client } = fakeClient({
      rpc: { create_maintenance_report: ok([created]) },
      tables: { maintenance_reports: ok({ dorm_id: "dorm-1" }) },
      upload: { data: null, error: { message: "network" } },
    });
    const result = await reports.createReport(input, new Blob(["x"]), client);
    expect(result).toMatchObject({
      ok: true,
      data: { report: { id: "r-1", photoPath: null }, photoError: "failed" },
    });
  });

  it("refuses a photo over 5 MB before uploading it", async () => {
    const { client, calls } = fakeClient({});
    const big = new Blob([new Uint8Array(reports.MAX_PHOTO_BYTES + 1)]);
    expect(await reports.attachReportPhoto("r-1", big, client)).toEqual({
      ok: false,
      error: "too_large",
    });
    expect(calls).toEqual([]);
  });

  it("getDormReports is null for someone who is not a dorm_admin", async () => {
    const { client } = fakeClient({ tables: { user_roles: ok([]) } });
    expect(await reports.getDormReports(client)).toBeNull();
  });

  it("setReportStatus returns invalid_transition as a key", async () => {
    const { client } = fakeClient({ rpc: { set_report_status: raised("invalid_transition") } });
    expect(await reports.setReportStatus("r-1", "sent", client)).toEqual({
      ok: false,
      error: "invalid_transition",
    });
  });
});

describe("announcements (TODO-48)", () => {
  const announcement = (id: string, createdAt: string) => ({
    id,
    floor: null,
    category: "water",
    title: "Apa",
    body: "",
    is_official: false,
    author_name: "demo.admin",
    created_at: createdAt,
    expires_at: "2026-12-10T10:00:00Z",
    can_delete: false,
  });

  it("is null for someone who is not a member, and throws on other errors", async () => {
    const notMember = fakeClient({ rpc: { dorm_announcements: raised("not_member") } });
    expect(await announcements.getDormAnnouncements(false, notMember.client)).toBeNull();
    const broken = fakeClient({
      rpc: { dorm_announcements: { data: null, error: { message: "down" } } },
    });
    await expect(announcements.getDormAnnouncements(false, broken.client)).rejects.toThrow();
  });

  it("counts only today's announcements, by Bucharest's calendar", async () => {
    const { client } = fakeClient({
      rpc: {
        dorm_announcements: ok([
          // 23:30 UTC on the 3rd is already the 4th in Bucharest (UTC+2).
          announcement("a", "2026-12-03T23:30:00Z"),
          announcement("b", "2026-12-03T21:00:00Z"),
        ]),
      },
    });
    expect(
      await announcements.countTodayAnnouncements(new Date("2026-12-04T10:00:00Z"), client),
    ).toBe(1);
  });
});

describe("expenses (TODO-49)", () => {
  it("formats bani as lei", () => {
    expect(formatLei(2000)).toBe("20,00 lei");
    expect(formatLei(-1000)).toBe("-10,00 lei");
    expect(formatLei(334)).toBe("3,34 lei");
    expect(formatLei(5)).toBe("0,05 lei");
  });

  it("maps room_balances and is null outside a room", async () => {
    const { client } = fakeClient({
      rpc: {
        room_balances: ok([
          {
            user_id: "u1",
            display_name: "demo.coleg1",
            balance_cents: 2000,
            is_me: true,
            is_active: true,
          },
        ]),
      },
    });
    expect(await getRoomBalances(client)).toEqual([
      { userId: "u1", displayName: "demo.coleg1", balanceCents: 2000, isMe: true, isActive: true },
    ]);
    const outside = fakeClient({ rpc: { room_balances: raised("not_member") } });
    expect(await getRoomBalances(outside.client)).toBeNull();
  });
});

describe("loans (TODO-50)", () => {
  it("is null outside a dorm, and already_taken is a key", async () => {
    const outside = fakeClient({ rpc: { dorm_loan_board: raised("not_member") } });
    expect(await getLoanBoard(outside.client)).toBeNull();
    const late = fakeClient({ rpc: { offer_to_lend: raised("already_taken") } });
    expect(await offerToLend("l-1", late.client)).toEqual({ ok: false, error: "already_taken" });
  });
});
