import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  buildReminderEmail,
  bucharestTime,
  minutesUntil,
  REMINDER_WINDOW_MS,
  type ReminderCandidate,
  selectDueBookings,
} from "./reminders.ts";

const NOW = new Date("2026-12-07T16:00:00Z"); // 18:00 in Bucharest (winter, UTC+2)
const MINUTE = 60 * 1000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE).toISOString();

const booking = (id: string, minutes: number, extra: Partial<ReminderCandidate> = {}): ReminderCandidate => ({
  id,
  status: "active",
  remind: true,
  reminder_sent_at: null,
  starts_at: at(minutes),
  ...extra,
});

const ids = (list: ReminderCandidate[]) => list.map((b) => b.id);

Deno.test("a slot in 25 minutes is due", () => {
  assertEquals(ids(selectDueBookings([booking("a", 25)], NOW)), ["a"]);
});

Deno.test("a slot in 31 minutes is not due yet, at exactly 30 it is", () => {
  assertEquals(ids(selectDueBookings([booking("a", 31)], NOW)), []);
  assertEquals(ids(selectDueBookings([booking("a", REMINDER_WINDOW_MS / MINUTE)], NOW)), ["a"]);
});

Deno.test("a slot that already started or starts right now is not due", () => {
  assertEquals(ids(selectDueBookings([booking("a", -5), booking("b", 0)], NOW)), []);
});

Deno.test("remind = false gets no email", () => {
  assertEquals(ids(selectDueBookings([booking("a", 25, { remind: false })], NOW)), []);
});

Deno.test("a reminder already sent is not sent twice", () => {
  assertEquals(ids(selectDueBookings([booking("a", 25, { reminder_sent_at: at(-1) })], NOW)), []);
});

Deno.test("a cancelled booking gets no email", () => {
  assertEquals(ids(selectDueBookings([booking("a", 25, { status: "cancelled" })], NOW)), []);
});

Deno.test("only the due ones are kept, ordered by start", () => {
  const list = [booking("late", 29), booking("far", 90), booking("soon", 5), booking("off", 10, { remind: false })];
  assertEquals(ids(selectDueBookings(list, NOW)), ["soon", "late"]);
});

Deno.test("time is in Romanian time in winter and in summer", () => {
  assertEquals(bucharestTime("2026-12-07T16:00:00Z"), "18:00");
  assertEquals(bucharestTime("2026-07-07T15:00:00Z"), "18:00");
});

Deno.test("minutes until the slot, at least 1", () => {
  assertEquals(minutesUntil(at(25), NOW), 25);
  assertEquals(minutesUntil(at(0), NOW), 1);
});

Deno.test("the email says the machine, the time and how long is left", () => {
  const email = buildReminderEmail({
    to: "ana@example.test",
    displayName: "Ana",
    machineLabel: "Mașina 1, parter",
    startsAt: at(30),
    now: NOW,
  });
  assertEquals(email.to, "ana@example.test");
  assert(email.subject.includes("18:30"));
  assert(email.text.includes("Ai Mașina 1, parter la 18:30, peste 30 minute."));
  assert(email.html.includes("<strong>18:30</strong>"));
});

Deno.test("text typed by people is escaped in the HTML", () => {
  const email = buildReminderEmail({
    to: "x@example.test",
    displayName: "<img src=x onerror=alert(1)>",
    machineLabel: "Mașina <b>1</b>",
    startsAt: at(10),
    now: NOW,
  });
  assert(!email.html.includes("<img"));
  assert(!email.html.includes("<b>1</b>"));
  assert(email.html.includes("&lt;img"));
});
