import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  acceptConsent,
  choose,
  horizontalOverflow,
  joinWithCode,
  signIn,
  signInWithRoom,
  signOut,
  studentEmail,
} from "./dorm-helpers";

// The main journeys of docs/qa/dorm-manager.md, on the demo data (no Supabase needed).
// A unique email per test keeps them apart; each test also starts with empty localStorage.

const PHOTO = path.join(__dirname, "fixtures", "leak.jpg");

test.describe("login", () => {
  test("refuses another domain and a wrong code, then signs in with the demo code", async ({
    page,
  }) => {
    await page.goto("/login?next=/dorm");
    await page.getByLabel("Adresa de email").fill("cineva@gmail.com");
    await page.getByRole("button", { name: "Trimite codul" }).click();
    await expect(
      page.getByText(
        "Folosește adresa de student (@stud.ubbcluj.ro) sau adresa de la facultate, dacă ai primit acces de administrator.",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Codul din email")).toHaveCount(0);

    await page.getByLabel("Adresa de email").fill(studentEmail("e2e.login"));
    await page.getByRole("button", { name: "Trimite codul" }).click();
    await page.getByLabel("Codul din email").fill("000000");
    await page.getByRole("button", { name: "Intră", exact: true }).click();
    await expect(page.getByText("Codul nu e corect sau a expirat.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Codul din email").fill("123456");
    await page.getByRole("button", { name: "Intră", exact: true }).click();
    await acceptConsent(page);
    await expect(page).toHaveURL(/\/dorm$/);
    await expect(page.getByRole("heading", { level: 1, name: "Intră în camera ta" })).toBeVisible();

    await signOut(page);
    await page.goto("/dorm");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("invite code", () => {
  test("an expired code is refused, DEMO2026 opens room 204", async ({ page }) => {
    await signIn(page, studentEmail("e2e.invite"));

    await joinWithCode(page, "EXPIRAT6");
    await expect(page.getByText("Codul a expirat, cere unul nou.")).toBeVisible();

    await joinWithCode(page, "DEMO2026");
    await expect(page.getByRole("heading", { level: 1, name: /Camera 204/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Spălătoria/ })).toBeVisible();
  });
});

test.describe("laundry", () => {
  test("book a free slot tomorrow, see it in my bookings, then cancel it", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.laundry"));
    await page.goto("/dorm/laundry");

    // Tomorrow always has free slots, whatever time the test runs.
    const tomorrow = page.getByRole("button", { name: "Mâine" });
    await tomorrow.click();
    await expect(tomorrow).toHaveAttribute("aria-pressed", "true");
    // On a phone one machine shows at a time, picked with a tab; on a desktop all show.
    await expect(page.getByRole("heading", { level: 3 }).first()).toBeVisible();
    const tab = page
      .getByRole("group", { name: "Mașina" })
      .getByRole("button", { name: "Mașina 2, parter" });
    if (await tab.isVisible()) await tab.click();
    const machine = page.getByRole("region", { name: "Mașina 2, parter" });
    const slot = machine.getByRole("button", { name: /Liber$/ }).first();
    const time = (await slot.locator("span").first().textContent())?.trim() ?? "";
    expect(time).toMatch(/^\d\d:\d\d–\d\d:\d\d$/);

    await slot.click();
    await page
      .getByRole("group", { name: "Confirmă rezervarea" })
      .getByRole("button", { name: "Rezervă", exact: true })
      .click();
    await expect(page.getByText("Rezervarea e făcută.")).toBeVisible();

    const mine = page.getByRole("region", { name: "Rezervările mele" });
    const booking = mine.getByRole("listitem").filter({ hasText: `Mâine, ${time}` });
    await expect(booking).toContainText("Mașina 2, parter");
    await expect(machine.getByRole("listitem").filter({ hasText: time })).toContainText(
      "Rezervarea ta",
    );

    await booking.getByRole("button", { name: "Anulează" }).click();
    await expect(mine.getByRole("listitem").filter({ hasText: `Mâine, ${time}` })).toHaveCount(0);
    await expect(
      machine.getByRole("button", { name: new RegExp(`^${time} Liber$`) }),
    ).toBeVisible();
  });
});

test.describe("maintenance reports", () => {
  test("a report with a photo shows up in my reports", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.report"));
    await page.goto("/dorm/reports/new");

    await choose(page, "Instalații sanitare");
    await choose(page, "În camera mea");
    const description = "Curge robinetul de la chiuvetă de aseară.";
    await page.getByLabel("Descrierea").fill(description);
    await page.getByLabel("Poză (opțional)").setInputFiles(PHOTO);
    await expect(page.getByRole("button", { name: "Scoate poza" })).toBeVisible();

    await page.getByRole("button", { name: "Trimite raportul" }).click();
    await expect(page).toHaveURL(/\/dorm\/reports\?sent=1$/);
    await expect(page.getByText("Raportul a fost trimis administratorului.")).toBeVisible();
    const report = page.getByRole("listitem").filter({ hasText: description });
    await expect(report).toContainText("Cu poză");
    await expect(report).toContainText("Trimis");
  });
});

test.describe("announcements", () => {
  test("a new announcement appears in the list", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.announce"));
    await page.goto("/dorm/announcements/new");

    await choose(page, "Eveniment");
    const title = "Turneu de șah vineri seara";
    await page.getByLabel("Titlul").fill(title);
    await page.getByLabel("Textul (opțional)").fill("În sala de lectură, de la 19:00.");
    await page.getByRole("button", { name: "Publică anunțul" }).click();

    await expect(page).toHaveURL(/\/dorm\/announcements\?posted=1$/);
    await expect(page.getByText("Anunțul a fost publicat.")).toBeVisible();
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByRole("link", { name: `Trimite pe WhatsApp: ${title}` })).toHaveAttribute(
      "href",
      /wa\.me/,
    );
  });
});

test.describe("expenses", () => {
  test("an expense split with a roommate updates the balance", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.expense"));
    await page.goto("/dorm/expenses");
    await expect(page.getByText("Ești la zi.")).toBeVisible();

    await page.getByRole("button", { name: "Adaugă o cheltuială" }).click();
    await page.getByLabel("Suma (lei)").fill("30,00");
    await page.getByLabel("Pe ce?").fill("Detergent");
    await page.getByRole("button", { name: "Salvează cheltuiala" }).click();

    // Split between me and ion.popescu, who also lives in room 204.
    await expect(page.getByText("Cheltuiala a fost adăugată.")).toBeVisible();
    await expect(page.getByText("Ai de primit 15,00 lei")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Detergent" })).toContainText(
      "30,00 lei",
    );
  });
});

test.describe("loans", () => {
  test("a request is answered by a neighbour, who then marks it returned", async ({ page }) => {
    const item = "Fier de călcat de test";
    await signInWithRoom(page, studentEmail("e2e.borrower"));
    await page.goto("/dorm/loans");
    await page.getByRole("button", { name: "Cere ceva" }).click();
    await page.getByLabel("Ce îți trebuie?").fill(item);
    await page.getByRole("button", { name: "Trimite cererea" }).click();
    await expect(page.getByText("Cererea a fost trimisă.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Cererile mele" })).toContainText(
      "Așteaptă un vecin",
    );

    await signOut(page);
    await signInWithRoom(page, studentEmail("e2e.lender"));
    await page.goto("/dorm/loans");
    await page
      .getByRole("region", { name: "Cereri deschise în cămin" })
      .getByRole("listitem")
      .filter({ hasText: item })
      .getByRole("button", { name: "Îl am eu" })
      .click();
    const lent = page.getByRole("region", { name: "Ce am împrumutat altora" });
    await expect(lent).toContainText("L-ai împrumutat lui e2e.borrower, camera 204");

    await lent.getByRole("button", { name: "Mi l-a dat înapoi" }).click();
    await expect(lent).toContainText("Ți l-a dat înapoi");
  });
});

test.describe("at 375px", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test("the laundry has no horizontal scroll", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.narrow.laundry"));
    await page.goto("/dorm/laundry");
    await expect(page.getByRole("region", { name: "Rezervările mele" })).toBeVisible();
    const tomorrow = page.getByRole("button", { name: "Mâine" });
    await tomorrow.click();
    await expect(tomorrow).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /Liber$/ }).first()).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test("the report form has no horizontal scroll", async ({ page }) => {
    await signInWithRoom(page, studentEmail("e2e.narrow.report"));
    await page.goto("/dorm/reports/new");
    await expect(page.getByRole("button", { name: "Trimite raportul" })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });
});
