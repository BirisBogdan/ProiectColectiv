import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_OTP, verifyCode } from "@/features/dorm/mock/auth";
import { resetDemo } from "@/features/dorm/mock/store";
import {
  cancelMyRoomRequest,
  checkRoomRequest,
  createRoomRequest,
  getMyRoomRequests,
  resetRoomRequestsDemo,
  setDemoRoomRequestStatus,
  type NewRoomRequest,
} from "@/features/rooms/mock/requests";
import { stubBrowserStorage } from "./dorm-test-storage";

// Monday 7 December 2026, 10:00 in Bucharest (UTC+2 in winter), inside the demo teaching period.
const NOW = new Date("2026-12-07T08:00:00Z");
const STUDENT = "test@stud.ubbcluj.ro";
const REASON = "Pregătim prezentarea de grup pentru proiectul colectiv.";

/** Monday 14 December 2026, `from`–`to` in Bucharest; c-510 has classes 08:00-16:00. */
function request(from: string, to: string, extra: Partial<NewRoomRequest> = {}): NewRoomRequest {
  return {
    roomId: "c-510",
    startsAt: `2026-12-14T${from}:00+02:00`,
    endsAt: `2026-12-14T${to}:00+02:00`,
    attendees: 10,
    reason: REASON,
    ...extra,
  };
}

describe("checkRoomRequest (the rules of create_room_request, TODO-69)", () => {
  it("accepts a valid request after the classes", () => {
    expect(checkRoomRequest(request("18:00", "20:00"), STUDENT, [], NOW)).toBeNull();
  });

  it("refuses anyone without a student email", () => {
    expect(
      checkRoomRequest(request("18:00", "20:00"), "secretariat@ubbcluj.ro", [], NOW),
    ).toBe("not_student");
  });

  // The same codes as create_room_request, so the form explains each one on Supabase too.
  it.each([
    ["an unknown room", request("18:00", "20:00", { roomId: "nu-exista" }), "room_not_found"],
    ["an end before the start", request("20:00", "18:00"), "invalid_time"],
    ["no attendees", request("18:00", "20:00", { attendees: 0 }), "invalid_attendees"],
    ["a fractional count", request("18:00", "20:00", { attendees: 2.5 }), "invalid_attendees"],
    ["a short reason", request("18:00", "20:00", { reason: "  prea scurt   " }), "invalid_reason"],
    ["a long reason", request("18:00", "20:00", { reason: "a".repeat(501) }), "invalid_reason"],
  ] as const)("refuses %s as %s", (_, input, error) => {
    expect(checkRoomRequest(input, STUDENT, [], NOW)).toBe(error);
  });

  it("needs 24 hours of notice and at most 30 days ahead", () => {
    const tomorrow = {
      ...request("18:00", "20:00"),
      startsAt: "2026-12-08T09:30:00+02:00",
      endsAt: "2026-12-08T10:00:00+02:00",
    };
    expect(checkRoomRequest(tomorrow, STUDENT, [], NOW)).toBe("too_soon");
    const farAway = {
      ...request("18:00", "20:00"),
      startsAt: "2027-01-08T18:00:00+02:00",
      endsAt: "2027-01-08T20:00:00+02:00",
    };
    expect(checkRoomRequest(farAway, STUDENT, [], NOW)).toBe("too_far");
  });

  it("lasts at most 4 hours, between 08:00 and 22:00", () => {
    expect(checkRoomRequest(request("16:00", "20:30"), STUDENT, [], NOW)).toBe("too_long");
    expect(checkRoomRequest(request("21:00", "22:30"), STUDENT, [], NOW)).toBe("outside_hours");
    expect(checkRoomRequest(request("18:00", "22:00"), STUDENT, [], NOW)).toBeNull();
  });

  it("refuses more people than the room holds", () => {
    expect(checkRoomRequest(request("18:00", "20:00", { attendees: 41 }), STUDENT, [], NOW)).toBe(
      "over_capacity",
    );
  });

  it("refuses an interval with a class, but not one that starts when the class ends", () => {
    expect(checkRoomRequest(request("15:00", "17:00"), STUDENT, [], NOW)).toBe("room_has_class");
    expect(checkRoomRequest(request("16:00", "18:00"), STUDENT, [], NOW)).toBeNull();
  });
});

describe("the room request mock", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    stubBrowserStorage();
    resetDemo();
    resetRoomRequestsDemo();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("needs a session", async () => {
    expect(await createRoomRequest(request("18:00", "20:00"), NOW)).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });

  it("keeps a sent request as pending, and it expires once its start has passed", async () => {
    await verifyCode(STUDENT, DEMO_OTP);
    const sent = await createRoomRequest(request("18:00", "20:00"), NOW);
    expect(sent.ok && sent.data).toMatchObject({ roomCode: "C510", status: "pending" });

    expect((await getMyRoomRequests(NOW)).map((item) => item.status)).toEqual(["pending"]);
    const later = new Date("2026-12-14T16:30:00Z");
    expect((await getMyRoomRequests(later)).map((item) => item.status)).toEqual(["expired"]);
  });

  it("allows 3 pending requests per student, not a fourth", async () => {
    await verifyCode(STUDENT, DEMO_OTP);
    for (const [from, to] of [["16:00", "17:00"], ["17:00", "18:00"], ["18:00", "19:00"]]) {
      expect((await createRoomRequest(request(from, to), NOW)).ok).toBe(true);
    }
    expect(await createRoomRequest(request("19:00", "20:00"), NOW)).toEqual({
      ok: false,
      error: "too_many_pending",
    });
  });

  it("refuses an interval that overlaps an approved request, for anyone", async () => {
    await verifyCode(STUDENT, DEMO_OTP);
    const first = await createRoomRequest(request("18:00", "20:00"), NOW);
    if (!first.ok) throw new Error("the first request should pass");
    setDemoRoomRequestStatus(first.data.id, "approved", null, NOW);

    await verifyCode("altcineva@stud.ubbcluj.ro", DEMO_OTP);
    expect(await createRoomRequest(request("19:00", "21:00"), NOW)).toEqual({
      ok: false,
      error: "room_taken",
    });
    // Pending requests may overlap: the admin decides between them.
    setDemoRoomRequestStatus(first.data.id, "rejected", "Sala e ocupată.", NOW);
    expect((await createRoomRequest(request("19:00", "21:00"), NOW)).ok).toBe(true);
  });

  it("shows each student only their own requests, and only the author cancels", async () => {
    await verifyCode(STUDENT, DEMO_OTP);
    const sent = await createRoomRequest(request("18:00", "20:00"), NOW);
    if (!sent.ok) throw new Error("the request should pass");

    await verifyCode("altcineva@stud.ubbcluj.ro", DEMO_OTP);
    expect(await getMyRoomRequests(NOW)).toEqual([]);
    expect(await cancelMyRoomRequest(sent.data.id, NOW)).toEqual({
      ok: false,
      error: "not_found",
    });

    await verifyCode(STUDENT, DEMO_OTP);
    expect(await cancelMyRoomRequest(sent.data.id, NOW)).toEqual({ ok: true, data: null });
    expect((await getMyRoomRequests(NOW))[0].status).toBe("cancelled");
  });

  it("refuses to cancel twice, or after the start, with the codes of cancel_my_room_request", async () => {
    await verifyCode(STUDENT, DEMO_OTP);
    const sent = await createRoomRequest(request("18:00", "20:00"), NOW);
    if (!sent.ok) throw new Error("the request should pass");

    const afterStart = new Date(new Date(sent.data.startsAt).getTime() + 60_000);
    expect(await cancelMyRoomRequest(sent.data.id, afterStart)).toEqual({
      ok: false,
      error: "already_started",
    });
    expect((await cancelMyRoomRequest(sent.data.id, NOW)).ok).toBe(true);
    expect(await cancelMyRoomRequest(sent.data.id, NOW)).toEqual({
      ok: false,
      error: "invalid_status",
    });
  });
});
