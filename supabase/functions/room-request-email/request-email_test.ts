import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  buildDecisionEmail,
  buildNewRequestEmail,
  formatInterval,
  peopleLabel,
  type RequestForEmail,
} from "./request-email.ts";

const request: RequestForEmail = {
  roomCode: "C510",
  buildingName: "Clădirea Centrală",
  startsAt: "2026-12-18T14:00:00Z", // 16:00 on Friday 18 December in Romania (UTC+2)
  endsAt: "2026-12-18T16:00:00Z", // 18:00
  attendees: 25,
  reason: "Pregătire pentru concursul de algoritmică.",
  requesterName: "ion.popescu",
};

Deno.test("the interval is written in Romanian time, with the weekday", () => {
  assertEquals(formatInterval(request.startsAt, request.endsAt), "vineri 18 dec., 16:00–18:00");
});

Deno.test("in summer Romania is on UTC+3", () => {
  assertEquals(formatInterval("2026-07-01T07:00:00Z", "2026-07-01T09:00:00Z"), "miercuri 1 iul., 10:00–12:00");
});

Deno.test("an interval that ends after midnight names both days", () => {
  assertEquals(
    formatInterval("2026-12-18T21:00:00Z", "2026-12-18T23:00:00Z"),
    "vineri 18 dec., 23:00 – sâmbătă 19 dec., 01:00",
  );
});

Deno.test("the number of people follows Romanian grammar", () => {
  assertEquals(peopleLabel(1), "1 persoană");
  assertEquals(peopleLabel(2), "2 persoane");
  assertEquals(peopleLabel(12), "12 persoane");
  assertEquals(peopleLabel(19), "19 persoane");
  assertEquals(peopleLabel(20), "20 de persoane");
  assertEquals(peopleLabel(25), "25 de persoane");
  assertEquals(peopleLabel(100), "100 de persoane");
  assertEquals(peopleLabel(101), "101 persoane");
});

Deno.test("the email to the faculty names the room, the time and the people in the subject", () => {
  assertEquals(
    buildNewRequestEmail(request, "http://localhost:3000").subject,
    "[UBB Campus] Cerere nouă: sala C510, vineri 18 dec., 16:00–18:00, 25 de persoane",
  );
});

Deno.test("the email to the faculty holds the reason, the display name and the link to the admin page", () => {
  const { text } = buildNewRequestEmail(request, "http://localhost:3000/");
  assertStringIncludes(text, "Sala: C510, Clădirea Centrală");
  assertStringIncludes(text, "Intervalul: vineri 18 dec., 16:00–18:00");
  assertStringIncludes(text, "Cerută de: ion.popescu");
  assertStringIncludes(text, "Pregătire pentru concursul de algoritmică.");
  // The trailing slash of the site address does not double up.
  assertStringIncludes(text, "http://localhost:3000/admin/requests");
});

Deno.test("what a student typed cannot inject HTML into the email to the faculty", () => {
  const { html } = buildNewRequestEmail({ ...request, reason: '<script>alert("x")</script>' }, "http://localhost:3000");
  assertEquals(html.includes("<script>"), false);
  assertStringIncludes(html, "&lt;script&gt;");
});

Deno.test("each decision has its own subject", () => {
  const site = "http://localhost:3000";
  assertEquals(
    buildDecisionEmail(request, "approved", null, site).subject,
    "[UBB Campus] Cererea ta pentru sala C510 a fost aprobată",
  );
  assertEquals(
    buildDecisionEmail(request, "rejected", "Laboratorul e ocupat.", site).subject,
    "[UBB Campus] Cererea ta pentru sala C510 a fost respinsă",
  );
  assertEquals(
    buildDecisionEmail(request, "cancelled", "Sala e necesară pentru un examen.", site).subject,
    "[UBB Campus] Aprobarea pentru sala C510 a fost retrasă",
  );
});

Deno.test("the email to the student carries the room, the time, the note and the link to her requests", () => {
  const { text } = buildDecisionEmail(request, "approved", "Aprobat; lăsați sala în ordine.", "http://localhost:3000");
  assertStringIncludes(text, "Sala: C510, Clădirea Centrală");
  assertStringIncludes(text, "Intervalul: vineri 18 dec., 16:00–18:00");
  assertStringIncludes(text, "Nota facultății:\nAprobat; lăsați sala în ordine.");
  assertStringIncludes(text, "http://localhost:3000/rooms/requests");
});

Deno.test("without a note the email says so", () => {
  assertStringIncludes(buildDecisionEmail(request, "approved", null, "http://localhost:3000").text, "nicio notă");
  assertStringIncludes(buildDecisionEmail(request, "approved", "   ", "http://localhost:3000").text, "nicio notă");
});

Deno.test("the faculty's note cannot inject HTML into the email to the student", () => {
  const { html } = buildDecisionEmail(request, "rejected", "<b>x</b>", "http://localhost:3000");
  assertEquals(html.includes("<b>x</b>"), false);
  assertStringIncludes(html, "&lt;b&gt;x&lt;/b&gt;");
});
