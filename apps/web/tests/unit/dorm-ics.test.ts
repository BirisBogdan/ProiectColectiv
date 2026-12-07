import { describe, expect, it } from "vitest";
import { buildIcs, escapeIcsText, foldIcsLine, icsUtc } from "@/features/dorm/lib/ics";
import { bucharestToUtc } from "@/features/dorm/lib/time";

const NOW = new Date("2026-12-07T10:00:00Z");

describe("icsUtc", () => {
  it("writes an instant as UTC without separators", () => {
    expect(icsUtc("2026-12-07T16:00:00.000Z")).toBe("20261207T160000Z");
  });

  it("is right in winter (UTC+2) and in summer (UTC+3)", () => {
    expect(icsUtc(bucharestToUtc("2026-12-07", "18:00"))).toBe("20261207T160000Z");
    expect(icsUtc(bucharestToUtc("2026-07-07", "18:00"))).toBe("20260707T150000Z");
  });

  it("is right on the days the clocks change", () => {
    // 28 March 2027: at 03:00 the clocks go forward, so 07:00 is already UTC+3.
    expect(icsUtc(bucharestToUtc("2027-03-28", "07:00"))).toBe("20270328T040000Z");
    // 31 October 2027: at 04:00 the clocks go back, so 07:00 is UTC+2.
    expect(icsUtc(bucharestToUtc("2027-10-31", "07:00"))).toBe("20271031T050000Z");
  });
});

describe("escapeIcsText", () => {
  it("escapes backslash, semicolon, comma and new lines", () => {
    expect(escapeIcsText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });
});

describe("foldIcsLine", () => {
  it("leaves a short line alone", () => {
    expect(foldIcsLine("SUMMARY:Spalatorie")).toBe("SUMMARY:Spalatorie");
  });

  it("cuts a long line at 75 bytes and continues with a space", () => {
    const folded = foldIcsLine(`SUMMARY:${"a".repeat(200)}`);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(new TextEncoder().encode(lines[0]).length).toBeLessThanOrEqual(75);
    for (const line of lines.slice(1)) {
      expect(line.startsWith(" ")).toBe(true);
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(lines.join("").replace(/ /g, "")).toBe(`SUMMARY:${"a".repeat(200)}`);
  });

  it("never cuts a character with diacritics in the middle", () => {
    const folded = foldIcsLine(`SUMMARY:${"ș".repeat(100)}`);
    expect(folded.split("\r\n").join("").replace(/ /g, "")).toBe(`SUMMARY:${"ș".repeat(100)}`);
  });
});

describe("buildIcs", () => {
  const ics = buildIcs({
    uid: "booking-1",
    title: "Spălătoria: Mașina 1, parter",
    startsAt: "2026-12-07T16:00:00.000Z",
    endsAt: "2026-12-07T17:30:00.000Z",
    now: NOW,
  });

  it("is one calendar with one event, with CRLF line ends", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("has the slot's times in UTC and a stable id", () => {
    expect(ics).toContain("DTSTART:20261207T160000Z\r\n");
    expect(ics).toContain("DTEND:20261207T173000Z\r\n");
    expect(ics).toContain("DTSTAMP:20261207T100000Z\r\n");
    expect(ics).toContain("UID:booking-1@ubb-campus\r\n");
  });

  it("escapes the title", () => {
    expect(ics).toContain("SUMMARY:Spălătoria: Mașina 1\\, parter\r\n");
  });

  it("has an alarm 30 minutes before", () => {
    expect(ics).toContain("BEGIN:VALARM\r\nACTION:DISPLAY");
    expect(ics).toContain("TRIGGER:-PT30M\r\n");
  });
});
