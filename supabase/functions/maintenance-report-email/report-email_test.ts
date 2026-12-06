import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { buildReportEmail, escapeHtml, formatBucharest, type ReportForEmail } from "./report-email.ts";

const base: ReportForEmail = {
  category: "plumbing",
  description: "Curge robinetul de la chiuvetă.",
  location: null,
  roomNumber: "214",
  dormName: "Căminul X",
  authorName: "ion.popescu",
  createdAt: "2026-12-06T22:01:00Z", // 00:01 on the 7th in Romania
  photoUrl: null,
};

Deno.test("the subject names the category, the room and the dorm", () => {
  assertEquals(
    buildReportEmail(base).subject,
    "[UBB Campus] Raport nou: Instalații sanitare, camera 214, Căminul X",
  );
});

Deno.test("a common space is named by its location", () => {
  const email = buildReportEmail({ ...base, roomNumber: null, location: "Holul de la etajul 1", category: "electrical" });
  assertEquals(email.subject, "[UBB Campus] Raport nou: Instalații electrice, Holul de la etajul 1, Căminul X");
});

Deno.test("a report that names no place is a common space", () => {
  assertStringIncludes(buildReportEmail({ ...base, roomNumber: null }).subject, "spațiu comun");
});

Deno.test("an unknown category falls back to Altele", () => {
  assertStringIncludes(buildReportEmail({ ...base, category: "zgomot" }).subject, "Altele");
});

Deno.test("the text holds category, place, time in Romania, author and description", () => {
  const { text } = buildReportEmail(base);
  assertStringIncludes(text, "Categoria: Instalații sanitare");
  assertStringIncludes(text, "Locul: camera 214");
  assertStringIncludes(text, "Data și ora: 07.12.2026, 00:01");
  assertStringIncludes(text, "Trimis de: ion.popescu");
  assertStringIncludes(text, "Curge robinetul de la chiuvetă.");
});

Deno.test("without a photo it says so, with a photo it has the link and its validity", () => {
  assertStringIncludes(buildReportEmail(base).text, "Poza: fără poză");
  const withPhoto = buildReportEmail({ ...base, photoUrl: "https://example.test/poza?token=abc" });
  assertStringIncludes(withPhoto.text, "valabil 7 zile): https://example.test/poza?token=abc");
  assertStringIncludes(withPhoto.html, 'href="https://example.test/poza?token=abc"');
});

Deno.test("the email never holds an email address", () => {
  const { text, html, subject } = buildReportEmail(base);
  assertEquals(`${subject}${text}${html}`.includes("@"), false);
});

Deno.test("what a student typed cannot add HTML to the email", () => {
  const { html } = buildReportEmail({
    ...base,
    description: '<script>alert("x")</script>\nA doua linie',
    authorName: "<b>eu</b>",
    location: null,
  });
  assertEquals(html.includes("<script>"), false);
  assertEquals(html.includes("<b>eu</b>"), false);
  assertStringIncludes(html, "&lt;script&gt;");
  assertStringIncludes(html, "<br>A doua linie");
});

Deno.test("escapeHtml handles the five special characters", () => {
  assertEquals(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});

Deno.test("time is shown in Romanian time, summer and winter", () => {
  assertEquals(formatBucharest("2026-07-01T09:30:00Z"), "01.07.2026, 12:30"); // UTC+3
  assertEquals(formatBucharest("2026-12-01T09:30:00Z"), "01.12.2026, 11:30"); // UTC+2
});
