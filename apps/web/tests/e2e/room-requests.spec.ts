import { expect, test } from "@playwright/test";
import { horizontalOverflow, signOut, studentEmail } from "./dorm-helpers";
import {
  fillLogin,
  freezeClock,
  requestWith,
  sendRequest,
  signInAsAdmin,
  signInTo,
  submitRequest,
} from "./room-request-helpers";

// TODO-76: a student asks for a room, the faculty admin answers, the student sees the answer.
// The manual checklist is docs/qa/room-requests.md. Room 5/I has no classes in the demo
// timetable, C510 has classes back to back from 08:00 to 16:00.

const REASON = "Pregătim prezentarea proiectului de grup, grupa 213.";
const OTHER_REASON = "Repetăm pentru examenul de algoritmi cu toată seria.";

test.beforeEach(async ({ page }) => {
  await freezeClock(page);
});

test("a request is approved: the student sees the answer, the overlapping one is rejected", async ({
  page,
}) => {
  // The first student starts from the room page, signed out, and comes back to the form.
  await page.goto("/rooms/5-i");
  await page.getByRole("link", { name: "Cere sala" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await fillLogin(page, studentEmail("e2e.first"));
  await page.waitForURL((url) => url.pathname === "/rooms/5-i/request");
  await expect(page.getByText(/Sala nu e rezervată până nu aprobă decanatul/)).toBeVisible();
  await submitRequest(page, { start: "18:00", end: "20:00", attendees: 18, reason: REASON });
  await expect(page.getByRole("heading", { name: "Cererea a fost trimisă" })).toBeVisible();

  await page.getByRole("link", { name: "Vezi cererile mele" }).click();
  await expect(requestWith(page, REASON)).toContainText("În așteptare");
  await page.goto("/rooms/5-i");
  await expect(page.getByText(/Ai o cerere în așteptare pentru/)).toBeVisible();
  await page.goto("/rooms/requests"); // on a phone the room is a sheet over the header
  await signOut(page);

  // Another student asks for the same room, one hour later: still allowed while both wait.
  await signInTo(page, studentEmail("e2e.second"), "/rooms/requests");
  await sendRequest(page, "5-i", {
    start: "19:00",
    end: "21:00",
    attendees: 40,
    reason: OTHER_REASON,
  });
  await signOut(page);

  // The admin sees both, with the overlap, and approves the first.
  await signInAsAdmin(page);
  const card = requestWith(page, REASON);
  await expect(requestWith(page, OTHER_REASON)).toBeVisible();
  await expect(card).toContainText("e2e.first");
  await expect(card).not.toContainText("@stud.ubbcluj.ro");
  await expect(card).toContainText("Încă o cerere pe același interval");
  await card.getByRole("button", { name: "Aprobă" }).click();
  await card.getByLabel("Notă pentru student (opțional)").fill("Cheia e la portar.");
  await card.getByRole("button", { name: "Confirmă aprobarea" }).click();
  await expect(page.getByText("Cererea pentru 5/I a fost aprobată.")).toBeVisible();
  await expect(page.getByText("O cerere suprapusă a fost respinsă automat.")).toBeVisible();
  await expect(page.getByText("Nu sunt cereri în așteptare.")).toBeVisible();
  await signOut(page);

  // The first student: the badge, the answer with the note, then the badge is gone.
  await signInTo(page, studentEmail("e2e.first"), "/rooms");
  const badge = page.getByRole("status", { name: "1 cerere cu răspuns nou" });
  await expect(badge).toBeVisible();
  await page.getByRole("link", { name: /Cererile mele/ }).click();
  const answer = requestWith(page, REASON);
  await expect(answer).toContainText("Aprobată");
  await expect(answer).toContainText("Nota decanatului: Cheia e la portar.");
  await expect(answer).toContainText("Nou");
  await expect(badge).toHaveCount(0);
  await signOut(page);

  // The second student: rejected, and told why.
  await signInTo(page, studentEmail("e2e.second"), "/rooms/requests");
  await expect(requestWith(page, OTHER_REASON)).toContainText("Respinsă");
  await expect(requestWith(page, OTHER_REASON)).toContainText(
    "Sala a fost aprobată pentru o altă cerere în acest interval.",
  );
});

test("a rejection needs a note, and the student reads it", async ({ page }) => {
  await signInTo(page, studentEmail("e2e.rejected"), "/rooms/requests");
  await sendRequest(page, "5-i", { start: "10:00", end: "12:00", attendees: 10, reason: REASON });
  await signOut(page);

  await signInAsAdmin(page);
  const card = requestWith(page, REASON);
  await card.getByRole("button", { name: "Respinge" }).click();
  await card.getByRole("button", { name: "Confirmă respingerea" }).click();
  await expect(card.getByRole("alert")).toHaveText("Scrie un motiv de cel puțin 5 caractere.");
  await card.getByLabel("Motivul, pentru student (obligatoriu)").fill("Sala e în renovare.");
  await card.getByRole("button", { name: "Confirmă respingerea" }).click();
  await expect(page.getByText("Cererea pentru 5/I a fost respinsă.")).toBeVisible();
  await signOut(page);

  await signInTo(page, studentEmail("e2e.rejected"), "/rooms/requests");
  await expect(requestWith(page, REASON)).toContainText("Respinsă");
  await expect(requestWith(page, REASON)).toContainText("Sala e în renovare.");
});

test("the admin takes back an approval, with a reason", async ({ page }) => {
  await signInTo(page, studentEmail("e2e.takenback"), "/rooms/requests");
  await sendRequest(page, "5-i", { start: "10:00", end: "12:00", attendees: 10, reason: REASON });
  await signOut(page);

  await signInAsAdmin(page);
  const card = requestWith(page, REASON);
  await card.getByRole("button", { name: "Aprobă" }).click();
  await card.getByRole("button", { name: "Confirmă aprobarea" }).click(); // the note is optional
  await expect(page.getByText("Cererea pentru 5/I a fost aprobată.")).toBeVisible();
  await page.getByRole("button", { name: "Aprobate" }).click();
  await card.getByRole("button", { name: "Anulează aprobarea" }).click();
  await card.getByLabel("Motivul, pentru student (obligatoriu)").fill("Sala e luată de o ședință.");
  await card.getByRole("button", { name: "Confirmă anularea" }).click();
  await expect(page.getByText("Aprobarea pentru 5/I a fost anulată.")).toBeVisible();
  await signOut(page);

  await signInTo(page, studentEmail("e2e.takenback"), "/rooms/requests");
  await expect(requestWith(page, REASON)).toContainText("Anulată");
  await expect(requestWith(page, REASON)).toContainText("Sala e luată de o ședință.");
});

test("a student cancels a request, which leaves the admin's queue", async ({ page }) => {
  await signInTo(page, studentEmail("e2e.cancel"), "/rooms/requests");
  await sendRequest(page, "5-i", { start: "10:00", end: "12:00", attendees: 10, reason: REASON });
  await page.goto("/rooms/requests");
  const row = requestWith(page, REASON);
  await row.getByRole("button", { name: "Anulează cererea" }).click();
  await row.getByRole("button", { name: "Da, anulează" }).click();
  await expect(page.getByText("Cererea a fost anulată.")).toBeVisible();
  await expect(row).toContainText("Anulată");
  await expect(row.getByRole("button", { name: "Anulează cererea" })).toHaveCount(0);
  await signOut(page);

  await signInAsAdmin(page);
  await expect(page.getByText("Nu sunt cereri în așteptare.")).toBeVisible();
});

test("the form explains a refusal and keeps what was typed", async ({ page }) => {
  await signInTo(page, studentEmail("e2e.refused"), "/rooms/c-510/request");
  const during = { start: "15:00", end: "17:00", attendees: 10, reason: REASON };
  await submitRequest(page, during);
  await expect(
    page.getByText("Sala are curs în acest interval. Alege alt interval."),
  ).toBeVisible();
  await expect(page.getByLabel("Motivul")).toHaveValue(REASON);

  await submitRequest(page, { ...during, start: "16:00", end: "18:00", attendees: 41 });
  await expect(page.getByText("Sunt mai multe persoane decât locurile din sală.")).toBeVisible();

  // Monday is today: less than 24 hours ahead.
  await submitRequest(page, { ...during, date: "2026-12-07", start: "18:00", end: "20:00" });
  await expect(page.getByText("Cererea se trimite cu cel puțin 24 de ore înainte.")).toBeVisible();

  await submitRequest(page, { ...during, start: "16:00", end: "18:00" });
  await expect(page.getByRole("heading", { name: "Cererea a fost trimisă" })).toBeVisible();
});

test("the fourth waiting request is refused", async ({ page }) => {
  await signInTo(page, studentEmail("e2e.many"), "/rooms/requests");
  for (const [start, end] of [
    ["08:00", "10:00"],
    ["10:00", "12:00"],
    ["12:00", "14:00"],
  ]) {
    await sendRequest(page, "5-i", { start, end, attendees: 5, reason: REASON });
  }
  await page.goto("/rooms/5-i/request");
  await submitRequest(page, { start: "14:00", end: "16:00", attendees: 5, reason: REASON });
  await expect(page.getByText("Ai deja 3 cereri în așteptare.")).toBeVisible();
});

test("the admin page is a 404 for a student and asks a visitor to sign in", async ({ page }) => {
  await page.goto("/admin/requests");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Frequests$/);

  await fillLogin(page, studentEmail("e2e.curious"));
  await page.waitForURL((url) => url.pathname === "/admin/requests");
  await expect(page.getByRole("heading", { level: 1, name: "Pagina nu există." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administrare" })).toHaveCount(0);
});

test("the admin cannot ask for a room", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/rooms/5-i");
  await expect(page.getByRole("link", { name: "Vezi toată săptămâna" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cere sala" })).toHaveCount(0);
});

test("the request pages fit a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signInTo(page, studentEmail("e2e.narrow.request"), "/rooms/5-i/request");
  await expect(page.getByRole("button", { name: "Trimite cererea" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
  await sendRequest(page, "5-i", { start: "10:00", end: "12:00", attendees: 10, reason: REASON });
  await page.goto("/rooms/requests");
  await expect(requestWith(page, REASON)).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
  await signOut(page);
  await signInAsAdmin(page);
  await expect(requestWith(page, REASON)).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
});

// The requests of these tests stay in the browser, so the server cannot know them: this one reads
// the approved request of the demo timetable (c-512, Thursday 16:00, features/rooms/data/schedule.ts).
test("an approved request shows as „Rezervată” in the room's week, without an account", async ({
  page,
}) => {
  await page.goto("/rooms/c-512/week");
  const thursday = page.getByRole("region", { name: "Joi" });
  await expect(thursday).toContainText("16:00–18:00 · Rezervată (aprobat de decanat)");
  await expect(thursday).toContainText("Liberă 08:00–16:00");
});
