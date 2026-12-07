import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  BookError as MockBookError,
  CancelBookingError as MockCancelBookingError,
  LaundryBooking as MockLaundryBooking,
  LaundryMachineDay as MockLaundryMachineDay,
} from "@/features/dorm/mock/types";
import {
  bookSlot,
  cancelBooking,
  getLaundryDay,
  getMyBookings,
  setBookingReminder,
} from "@/features/dorm/queries/laundry";
import {
  BOOK_ERRORS,
  type BookError,
  type CancelBookingError,
  type LaundryBooking,
  type LaundryMachineDay,
} from "@/features/dorm/types";
import type { SessionBrowserSupabase } from "@/lib/supabase/client";

// TODO-44: laundry booking query wrappers against a fake Supabase client (no network).
// Overlap protection, DST and RLS are covered by supabase/tests/laundry_bookings.test.sql.

type Answer = { data: unknown; error: { message: string } | null };

function fakeClient(handlers: {
  rpc?: (name: string, args?: Record<string, unknown>) => Answer;
  bookings?: Answer;
}): { client: SessionBrowserSupabase; calls: string[] } {
  const calls: string[] = [];
  const query = {
    select: (columns: string) => {
      calls.push(`select ${columns}`);
      return query;
    },
    gt: (col: string) => {
      calls.push(`gt ${col}`);
      return query;
    },
    or: (filter: string) => {
      calls.push(`or ${filter}`);
      return query;
    },
    order: async (col: string) => {
      calls.push(`order ${col}`);
      return handlers.bookings ?? { data: [], error: null };
    },
  };
  const client = {
    from: (table: string) => {
      calls.push(`from ${table}`);
      return query;
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      calls.push(`rpc ${name}${args ? ` ${JSON.stringify(args)}` : ""}`);
      if (!handlers.rpc) throw new Error(`unexpected rpc ${name}`);
      return handlers.rpc(name, args);
    },
  };
  return { client: client as unknown as SessionBrowserSupabase, calls };
}

describe("dorm laundry queries (TODO-44)", () => {
  it("keeps the same types as the frontend mock", () => {
    expectTypeOf<LaundryMachineDay>().toEqualTypeOf<MockLaundryMachineDay>();
    expectTypeOf<LaundryBooking>().toEqualTypeOf<MockLaundryBooking>();
    expectTypeOf<BookError>().toEqualTypeOf<MockBookError>();
    expectTypeOf<CancelBookingError>().toEqualTypeOf<MockCancelBookingError>();
  });

  it("getLaundryDay returns not_member when my_dorm_id() is null", async () => {
    const { client, calls } = fakeClient({
      rpc: (name) => {
        if (name === "my_dorm_id") return { data: null, error: null };
        throw new Error(`unexpected ${name}`);
      },
    });
    expect(await getLaundryDay("2026-12-05", client)).toEqual({ ok: false, error: "not_member" });
    expect(calls).toEqual(["rpc my_dorm_id"]);
  });

  it("getLaundryDay groups rows by machine and keeps bookingId only on mine", async () => {
    const { client, calls } = fakeClient({
      rpc: (name) => {
        if (name === "my_dorm_id") return { data: "dorm-1", error: null };
        if (name === "laundry_day") {
          return {
            data: [
              {
                machine_id: "m-1",
                machine_label: "Mașina 1, parter",
                machine_kind: "washer",
                machine_status: "working",
                starts_at: "2026-12-05T05:00:00Z",
                ends_at: "2026-12-05T06:30:00Z",
                state: "mine",
                booking_id: "b-1",
              },
              {
                machine_id: "m-1",
                machine_label: "Mașina 1, parter",
                machine_kind: "washer",
                machine_status: "working",
                starts_at: "2026-12-05T06:30:00Z",
                ends_at: "2026-12-05T08:00:00Z",
                state: "booked",
                booking_id: null,
              },
            ],
            error: null,
          };
        }
        throw new Error(`unexpected ${name}`);
      },
    });

    const result = await getLaundryDay("2026-12-05", client);
    expect(result).toEqual({
      ok: true,
      data: [
        {
          machine: {
            id: "m-1",
            label: "Mașina 1, parter",
            kind: "washer",
            status: "working",
          },
          possiblyBroken: false,
          slots: [
            {
              startsAt: "2026-12-05T05:00:00Z",
              endsAt: "2026-12-05T06:30:00Z",
              state: "mine",
              bookingId: "b-1",
            },
            {
              startsAt: "2026-12-05T06:30:00Z",
              endsAt: "2026-12-05T08:00:00Z",
              state: "booked",
            },
          ],
        },
      ],
    });
    expect(calls).toContain('rpc laundry_day {"p_dorm_id":"dorm-1","p_date":"2026-12-05"}');
  });

  it("bookSlot maps the returned booking and all known errors", async () => {
    const ok = fakeClient({
      rpc: () => ({
        data: [
          {
            id: "b-1",
            machine_id: "m-1",
            machine_label: "Mașina 1, parter",
            starts_at: "2026-12-05T05:00:00Z",
            ends_at: "2026-12-05T06:30:00Z",
            status: "active",
            cancel_reason: null,
          },
        ],
        error: null,
      }),
    });

    expect(await bookSlot("m-1", "2026-12-05T05:00:00Z", ok.client)).toEqual({
      ok: true,
      data: {
        id: "b-1",
        machineId: "m-1",
        machineLabel: "Mașina 1, parter",
        startsAt: "2026-12-05T05:00:00Z",
        endsAt: "2026-12-05T06:30:00Z",
        status: "active",
        cancelReason: null,
        remind: true,
      },
    });

    for (const code of BOOK_ERRORS) {
      const err = fakeClient({ rpc: () => ({ data: null, error: { message: code } }) });
      expect(await bookSlot("m-1", "2026-12-05T05:00:00Z", err.client)).toEqual({
        ok: false,
        error: code,
      });
    }

    const unknown = fakeClient({ rpc: () => ({ data: null, error: { message: "boom" } }) });
    expect(await bookSlot("m-1", "2026-12-05T05:00:00Z", unknown.client)).toEqual({
      ok: false,
      error: "failed",
    });
  });

  it("cancelBooking maps success and known errors", async () => {
    expect(
      await cancelBooking("b-1", fakeClient({ rpc: () => ({ data: null, error: null }) }).client),
    ).toEqual({ ok: true, data: null });
    expect(
      await cancelBooking(
        "b-1",
        fakeClient({ rpc: () => ({ data: null, error: { message: "not_found" } }) }).client,
      ),
    ).toEqual({ ok: false, error: "not_found" });
    expect(
      await cancelBooking(
        "b-1",
        fakeClient({ rpc: () => ({ data: null, error: { message: "already_started" } }) }).client,
      ),
    ).toEqual({ ok: false, error: "already_started" });
  });

  it("setBookingReminder maps success and known errors", async () => {
    const ok = fakeClient({ rpc: () => ({ data: null, error: null }) });
    expect(await setBookingReminder("b-1", false, ok.client)).toEqual({ ok: true, data: null });
    expect(ok.calls.some((call) => call.startsWith("rpc set_laundry_reminder"))).toBe(true);
    expect(
      await setBookingReminder(
        "b-1",
        true,
        fakeClient({ rpc: () => ({ data: null, error: { message: "not_found" } }) }).client,
      ),
    ).toEqual({ ok: false, error: "not_found" });
    expect(
      await setBookingReminder(
        "b-1",
        true,
        fakeClient({ rpc: () => ({ data: null, error: { message: "boom" } }) }).client,
      ),
    ).toEqual({ ok: false, error: "failed" });
  });

  it("getMyBookings maps rows from laundry_bookings", async () => {
    const { client, calls } = fakeClient({
      bookings: {
        data: [
          {
            id: "b-1",
            machine_id: "m-1",
            starts_at: "2026-12-05T05:00:00Z",
            ends_at: "2026-12-05T06:30:00Z",
            status: "cancelled",
            cancel_reason: "machine_out_of_order",
            remind: false,
            laundry_machines: { label: "Mașina 1, parter" },
          },
        ],
        error: null,
      },
    });

    expect(await getMyBookings(client)).toEqual([
      {
        id: "b-1",
        machineId: "m-1",
        machineLabel: "Mașina 1, parter",
        startsAt: "2026-12-05T05:00:00Z",
        endsAt: "2026-12-05T06:30:00Z",
        status: "cancelled",
        cancelReason: "machine_out_of_order",
        remind: false,
      },
    ]);
    expect(calls).toContain("from laundry_bookings");
    expect(calls).toContain("order starts_at");
  });
});
