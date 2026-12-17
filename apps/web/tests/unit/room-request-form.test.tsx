import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { requestRoomHref } from "@/features/rooms/components/RequestRoomButton";
import {
  errorPlace,
  initialRequestValues,
  requestErrorText,
  RoomRequestForm,
  TIME_SLOTS,
  validateRoomRequest,
  type RoomRequestFormValues,
} from "@/features/rooms/components/RoomRequestForm";
import { ROOM_REQUEST_ERRORS } from "@/features/rooms/request-source";
import { messages } from "@/lib/i18n/messages";

const valid: RoomRequestFormValues = {
  date: "2026-12-14",
  start: "18:00",
  end: "20:00",
  attendees: "10",
  reason: "Pregătim prezentarea de grup pentru proiectul colectiv.",
};

describe("validateRoomRequest", () => {
  it("accepts a complete form", () => {
    expect(validateRoomRequest(valid)).toEqual({});
  });

  it.each([
    ["no day", { date: "" }, "date"],
    ["an impossible day", { date: "2026-02-30" }, "date"],
    ["an end equal to the start", { end: "18:00" }, "endBeforeStart"],
    ["an end before the start", { start: "19:00", end: "18:30" }, "endBeforeStart"],
    ["no people", { attendees: "" }, "attendees"],
    ["zero people", { attendees: "0" }, "attendees"],
    ["text instead of a number", { attendees: "zece" }, "attendees"],
    ["a fraction", { attendees: "2.5" }, "attendees"],
    ["a reason under 20 characters, spaces not counted", { reason: "   prea scurt    " }, "reasonShort"],
    ["a reason over 500 characters", { reason: "a".repeat(501) }, "reasonLong"],
  ] as const)("flags %s", (_, patch, key) => {
    expect(validateRoomRequest({ ...valid, ...patch })).toEqual({ [key]: true });
  });
});

describe("initialRequestValues (?start=&end= from the week view)", () => {
  it("fills the day and the times from Bucharest wall-clock values", () => {
    expect(initialRequestValues("2026-12-14T18:00", "2026-12-14T20:30")).toMatchObject({
      date: "2026-12-14",
      start: "18:00",
      end: "20:30",
      attendees: "",
      reason: "",
    });
  });

  it("reads ISO instants in Romanian time", () => {
    expect(
      initialRequestValues("2026-12-14T16:00:00Z", "2026-12-14T18:00:00Z"),
    ).toMatchObject({ date: "2026-12-14", start: "18:00", end: "20:00" });
  });

  it.each([
    ["nothing", null, null],
    ["only a start", "2026-12-14T18:00", null],
    ["two days", "2026-12-14T18:00", "2026-12-15T10:00"],
    ["off the half-hour grid", "2026-12-14T18:15", "2026-12-14T20:00"],
    ["outside 08:00-22:00", "2026-12-14T07:00", "2026-12-14T09:00"],
    ["an end before the start", "2026-12-14T20:00", "2026-12-14T18:00"],
    ["text", "mâine", "poimâine"],
  ])("ignores %s", (_, start, end) => {
    expect(initialRequestValues(start, end)).toEqual({
      date: "",
      start: "10:00",
      end: "12:00",
      attendees: "",
      reason: "",
    });
  });

  it("offers every half hour from 08:00 to 22:00", () => {
    expect(TIME_SLOTS[0]).toBe("08:00");
    expect(TIME_SLOTS[1]).toBe("08:30");
    expect(TIME_SLOTS.at(-1)).toBe("22:00");
    expect(TIME_SLOTS).toHaveLength(29);
  });
});

describe("the errors of create_room_request", () => {
  it.each([...ROOM_REQUEST_ERRORS, "failed" as const])("%s has its own message in both languages", (error) => {
    const ro = requestErrorText(error, messages.ro);
    const en = requestErrorText(error, messages.en);
    expect(ro).toBeTruthy();
    expect(en).toBeTruthy();
    expect(ro).not.toBe(en);
  });

  it("gives the messages the numbers of the rules", () => {
    expect(requestErrorText("room_has_class", messages.ro)).toBe(
      "Sala are curs în acest interval. Alege alt interval.",
    );
    expect(requestErrorText("too_many_pending", messages.ro)).toBe(
      "Ai deja 3 cereri în așteptare.",
    );
    expect(requestErrorText("too_soon", messages.ro)).toBe(
      "Cererea se trimite cu cel puțin 24 de ore înainte.",
    );
    expect(requestErrorText("too_far", messages.ro)).toContain("30 de zile");
    expect(requestErrorText("too_long", messages.ro)).toContain("4 ore");
    expect(requestErrorText("outside_hours", messages.ro)).toContain("08:00 și 22:00");
  });

  it("shows each one next to the field to fix", () => {
    expect(errorPlace("room_has_class")).toBe("when");
    expect(errorPlace("room_taken")).toBe("when");
    expect(errorPlace("too_soon")).toBe("when");
    expect(errorPlace("outside_hours")).toBe("when");
    expect(errorPlace("invalid_time")).toBe("when");
    expect(errorPlace("over_capacity")).toBe("attendees");
    expect(errorPlace("invalid_attendees")).toBe("attendees");
    expect(errorPlace("invalid_reason")).toBe("reason");
    expect(errorPlace("room_not_found")).toBe("form");
    expect(errorPlace("too_many_pending")).toBe("form");
    expect(errorPlace("failed")).toBe("form");
  });
});

describe("RoomRequestForm", () => {
  const html = renderToStaticMarkup(
    <RoomRequestForm
      roomId="c-510"
      roomCode="C510"
      capacity={40}
      initial={initialRequestValues("2026-12-14T18:00", "2026-12-14T20:00")}
    />,
  );

  it("says that it is a request, not a booking", () => {
    expect(html).toContain(messages.ro.rooms.request.notice);
    expect(html).toContain("Trimite cererea");
  });

  it("starts with the interval from the URL and the room's capacity", () => {
    expect(html).toContain('value="2026-12-14"');
    expect(html).toMatch(/<option value="18:00" selected="">/);
    expect(html).toMatch(/<option value="20:00" selected="">/);
    expect(html).toContain("Sala are 40 de locuri.");
  });

  it("does not guess a capacity that was not checked", () => {
    const unchecked = renderToStaticMarkup(
      <RoomRequestForm roomId="x" roomCode="X" capacity={null} initial={valid} />,
    );
    expect(unchecked).not.toContain("locuri");
  });
});

describe("requestRoomHref (the \"Cere sala\" button)", () => {
  it("is hidden while the session is not known yet", () => {
    expect(requestRoomHref("c-510", undefined)).toBeNull();
  });

  it("sends a signed-out visitor to the login, then back to the form", () => {
    expect(requestRoomHref("c-510", null)).toBe(
      `/login?next=${encodeURIComponent("/rooms/c-510/request")}`,
    );
  });

  it("opens the form for a student", () => {
    expect(
      requestRoomHref("c-510", { email: "ana@stud.ubbcluj.ro", displayName: "ana" }),
    ).toBe("/rooms/c-510/request");
  });

  it("is hidden for the faculty's staff, who answer requests", () => {
    expect(
      requestRoomHref("c-510", { email: "secretariat.demo@ubbcluj.ro", displayName: "secretariat.demo" }),
    ).toBeNull();
  });
});
