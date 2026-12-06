import { assertEquals } from "jsr:@std/assert@1";
import { ANTI_SPAM_WINDOW_MS, isDuplicateOfRecent, type EmailedReport, type ReportPlace } from "./rules.ts";

const NOW = new Date("2026-12-07T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MINUTE = 60 * 1000;

const room214: ReportPlace = { category: "plumbing", dorm_room_id: "room-214", location: null };
const hall: ReportPlace = { category: "electrical", dorm_room_id: null, location: "Holul de la etajul 1" };

const emailed = (place: ReportPlace, emailedAgo: number): EmailedReport => ({
  ...place,
  emailed_at: ago(emailedAgo),
});

Deno.test("nothing sent before: not a duplicate", () => {
  assertEquals(isDuplicateOfRecent(room214, [], NOW), false);
});

Deno.test("same category and room within 2 hours is a duplicate", () => {
  assertEquals(isDuplicateOfRecent(room214, [emailed(room214, 10 * MINUTE)], NOW), true);
});

Deno.test("at 1h59m it is a duplicate, at exactly 2 hours it is not", () => {
  assertEquals(isDuplicateOfRecent(room214, [emailed(room214, ANTI_SPAM_WINDOW_MS - MINUTE)], NOW), true);
  assertEquals(isDuplicateOfRecent(room214, [emailed(room214, ANTI_SPAM_WINDOW_MS)], NOW), false);
});

Deno.test("another category is not a duplicate", () => {
  assertEquals(isDuplicateOfRecent(room214, [emailed({ ...room214, category: "heating" }, MINUTE)], NOW), false);
});

Deno.test("another room is not a duplicate", () => {
  assertEquals(isDuplicateOfRecent(room214, [emailed({ ...room214, dorm_room_id: "room-215" }, MINUTE)], NOW), false);
});

Deno.test("a report about a room is not the same place as a common space", () => {
  const roomReport: ReportPlace = { category: "electrical", dorm_room_id: "room-214", location: null };
  assertEquals(isDuplicateOfRecent(roomReport, [emailed(hall, MINUTE)], NOW), false);
  assertEquals(isDuplicateOfRecent(hall, [emailed(roomReport, MINUTE)], NOW), false);
});

Deno.test("common spaces match by location, ignoring case and spaces", () => {
  const same = { ...hall, location: "  holul de la ETAJUL 1 " };
  assertEquals(isDuplicateOfRecent(hall, [emailed(same, MINUTE)], NOW), true);
  assertEquals(isDuplicateOfRecent(hall, [emailed({ ...hall, location: "Holul de la etajul 2" }, MINUTE)], NOW), false);
});

Deno.test("two reports with no location at all count as the same place", () => {
  const nowhere: ReportPlace = { category: "cleaning", dorm_room_id: null, location: null };
  assertEquals(isDuplicateOfRecent(nowhere, [emailed(nowhere, MINUTE)], NOW), true);
});

Deno.test("one matching email among others is enough", () => {
  const list = [emailed({ ...room214, category: "internet" }, MINUTE), emailed(room214, 30 * MINUTE), emailed(hall, MINUTE)];
  assertEquals(isDuplicateOfRecent(room214, list, NOW), true);
});
