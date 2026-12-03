import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookErrorMessage,
  dayLabel,
  pickDay,
  slotLabel,
  slotTimeRange,
} from "@/features/dorm/components/LaundryDayGrid";
import {
  addDays,
  bucharestDate,
  bucharestTime,
  bucharestToUtc,
  nextDays,
} from "@/features/dorm/lib/time";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { redeemInvite } from "@/features/dorm/mock/invites";
import {
  bookSlot,
  bookedByOthers,
  cancelBooking,
  getLaundryDay,
  getMyBookings,
  setMachineStatus,
  slotStarts,
} from "@/features/dorm/mock/laundry";
import { resetDemo } from "@/features/dorm/mock/store";
import { BOOK_ERRORS, type SlotState } from "@/features/dorm/mock/types";
import { messages } from "@/lib/i18n/messages";
import { stubBrowserStorage } from "./dorm-test-storage";

describe("slot labels and errors", () => {
  it.each([
    ["free", "Liber"],
    ["booked", "Ocupat"],
    ["mine", "Rezervarea ta"],
    ["past", "Trecut"],
  ] as [SlotState, string][])("labels a %s slot in words: %s", (state, label) => {
    expect(slotLabel(state, messages.ro)).toBe(label);
    expect(slotLabel(state, messages.en)).toBeTruthy();
  });

  it.each([...BOOK_ERRORS, "failed" as const])("has a message for %s", (error) => {
    expect(bookErrorMessage(error, messages.ro)).toBeTruthy();
    expect(bookErrorMessage(error, messages.en)).toBeTruthy();
  });

  it("says the messages the TODO asks for", () => {
    expect(bookErrorMessage("slot_taken", messages.ro)).toBe("Cineva tocmai a rezervat slotul.");
    expect(bookErrorMessage("too_many_bookings", messages.ro)).toBe(
      "Ai deja 2 rezervări viitoare.",
    );
  });
});

describe("Romania's time", () => {
  it("formats in Bucharest whatever the instant's zone, winter and summer", () => {
    expect(bucharestTime("2026-11-25T16:00:00Z")).toBe("18:00");
    expect(bucharestTime("2026-06-15T15:00:00Z")).toBe("18:00");
    expect(
      slotTimeRange({ startsAt: "2026-11-25T16:00:00Z", endsAt: "2026-11-25T17:30:00Z" }),
    ).toBe("18:00–19:30");
  });

  it("finds the instant of a Bucharest wall-clock time", () => {
    expect(bucharestToUtc("2026-11-25", "07:00").toISOString()).toBe("2026-11-25T05:00:00.000Z");
    expect(bucharestToUtc("2026-06-15", "07:00").toISOString()).toBe("2026-06-15T04:00:00.000Z");
  });

  it("gets the day the clocks go back right (last Sunday of October)", () => {
    // 25 Oct 2026: 04:00 summer time becomes 03:00 winter time, so 07:00 is UTC+2.
    expect(bucharestToUtc("2026-10-25", "07:00").toISOString()).toBe("2026-10-25T05:00:00.000Z");
    expect(bucharestToUtc("2026-10-24", "07:00").toISOString()).toBe("2026-10-24T04:00:00.000Z");
    const starts = slotStarts("2026-10-25").map((start) => bucharestTime(start));
    expect(starts).toEqual([
      "07:00",
      "08:30",
      "10:00",
      "11:30",
      "13:00",
      "14:30",
      "16:00",
      "17:30",
      "19:00",
      "20:30",
    ]);
  });

  it("gets the day the clocks go forward right (last Sunday of March)", () => {
    expect(bucharestToUtc("2027-03-28", "07:00").toISOString()).toBe("2027-03-28T04:00:00.000Z");
    expect(slotStarts("2027-03-28").map((start) => bucharestTime(start))[9]).toBe("20:30");
  });

  it("uses the Bucharest day, not the UTC one, near midnight", () => {
    expect(bucharestDate(new Date("2026-11-25T22:30:00Z"))).toBe("2026-11-26");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("day picker", () => {
  const now = new Date("2026-11-25T10:00:00Z");

  it("offers today and the next 6 days", () => {
    expect(nextDays(now, 7)).toEqual([
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
    ]);
  });

  it("keeps a valid ?day= and falls back to today otherwise", () => {
    expect(pickDay("2026-11-27", now)).toBe("2026-11-27");
    expect(pickDay("2026-12-02", now)).toBe("2026-11-25");
    expect(pickDay("2026-11-24", now)).toBe("2026-11-25");
    expect(pickDay("2026-02-30", now)).toBe("2026-11-25");
    expect(pickDay("ieri", now)).toBe("2026-11-25");
    expect(pickDay(null, now)).toBe("2026-11-25");
  });

  it("names today and tomorrow", () => {
    expect(dayLabel("2026-11-25", now, messages.ro, "ro")).toBe("Azi");
    expect(dayLabel("2026-11-26", now, messages.ro, "ro")).toBe("Mâine");
    expect(dayLabel("2026-11-27", now, messages.en, "en")).toMatch(/Fri/);
  });
});

describe("demo laundry", () => {
  const now = new Date("2026-11-25T10:00:00Z"); // 12:00 in Bucharest

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 });
    stubBrowserStorage();
    resetDemo();
    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    await redeemInvite("DEMO2026");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function freeSlots(machineId: string, date: string, count: number): string[] {
    return slotStarts(date)
      .filter((start) => start > now && !bookedByOthers(machineId, start.toISOString()))
      .slice(0, count)
      .map((start) => start.toISOString());
  }

  it("marks the past slots and never returns who booked", async () => {
    const day = await getLaundryDay("2026-11-25", now);
    expect(day.ok).toBe(true);
    if (!day.ok) return;
    const slots = day.data[0].slots;
    expect(
      slots.filter((slot) => slot.state === "past").map((slot) => bucharestTime(slot.startsAt)),
    ).toEqual(["07:00", "08:30", "10:00", "11:30"]);
    expect(JSON.stringify(day.data)).not.toMatch(/@|user|email/);
  });

  it("books, refuses a taken slot and the third booking, and cancels", async () => {
    const [first, second, third] = freeSlots("machine-1", "2026-11-26", 3);
    const booked = await bookSlot("machine-1", first, now);
    expect(booked.ok).toBe(true);
    expect(await bookSlot("machine-1", first, now)).toEqual({ ok: false, error: "slot_taken" });
    expect((await bookSlot("machine-1", second, now)).ok).toBe(true);
    expect(await bookSlot("machine-1", third, now)).toEqual({
      ok: false,
      error: "too_many_bookings",
    });

    const day = await getLaundryDay("2026-11-26", now);
    expect(day.ok && day.data[0].slots.filter((slot) => slot.state === "mine")).toHaveLength(2);

    if (!booked.ok) return;
    expect(await cancelBooking(booked.data.id, now)).toEqual({ ok: true, data: null });
    expect((await bookSlot("machine-1", third, now)).ok).toBe(true);
  });

  it("refuses a slot in the past, off the grid or too far ahead", async () => {
    expect(await bookSlot("machine-1", "2026-11-25T05:00:00.000Z", now)).toEqual({
      ok: false,
      error: "invalid_slot",
    });
    expect(await bookSlot("machine-1", "2026-11-26T05:15:00.000Z", now)).toEqual({
      ok: false,
      error: "invalid_slot",
    });
    const tooFar = freeSlots("machine-1", "2026-12-02", 1)[0];
    expect(await bookSlot("machine-1", tooFar, now)).toEqual({ ok: false, error: "invalid_slot" });
  });

  it("cancels future bookings with the reason when the admin takes a machine out", async () => {
    const [slot] = freeSlots("machine-2", "2026-11-26", 1);
    await bookSlot("machine-2", slot, now);
    expect(await setMachineStatus("machine-2", "out_of_order", now)).toEqual({
      ok: false,
      error: "not_dorm_admin",
    });

    await verifyCode("admin@stud.ubbcluj.ro", DEMO_OTP);
    expect(await setMachineStatus("machine-2", "out_of_order", now)).toEqual({
      ok: true,
      data: null,
    });

    await verifyCode("test@stud.ubbcluj.ro", DEMO_OTP);
    const bookings = await getMyBookings(now);
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      status: "cancelled",
      cancelReason: "machine_out_of_order",
    });
    expect(await bookSlot("machine-2", slot, now)).toEqual({
      ok: false,
      error: "machine_unavailable",
    });
  });

  it("shows the possibly-broken warning on the demo machine 3", async () => {
    const day = await getLaundryDay("2026-11-26", now);
    expect(
      day.ok && day.data.find((entry) => entry.machine.id === "machine-3")?.possiblyBroken,
    ).toBe(true);
    expect(
      day.ok && day.data.find((entry) => entry.machine.id === "machine-1")?.possiblyBroken,
    ).toBe(false);
  });
});
