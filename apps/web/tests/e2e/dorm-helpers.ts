import { expect, type Page } from "@playwright/test";

// Shared steps of the dorm tests (TODO-64). They run on the demo data
// (NEXT_PUBLIC_DORM_DATA_SOURCE=mock in playwright.config.ts), kept in the browser's
// localStorage. Every Playwright test gets a fresh browser context, so its localStorage starts
// empty and no test depends on another.

/** The demo login code (features/dorm/mock/auth.ts). */
export const DEMO_LOGIN_CODE = "123456";
/** The working demo invite: room 204, floor 2, which already has ion.popescu. */
export const DEMO_INVITE = "DEMO2026";

/** A student address that is unique to the test, so parallel runs never meet. */
export function studentEmail(name: string): string {
  return `${name}@stud.ubbcluj.ro`;
}

/** A new account sees the privacy policy before /dorm (TODO-65): ticks the box and accepts. */
export async function acceptConsent(page: Page): Promise<void> {
  await page.waitForURL((url) => url.pathname === "/consent");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/dorm");
}

/** Signs in with the demo code, accepts the privacy policy and waits for /dorm. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/login?next=/dorm");
  await page.getByLabel("Adresa de email").fill(email);
  await page.getByRole("button", { name: "Trimite codul" }).click();
  await page.getByLabel("Codul din email").fill(DEMO_LOGIN_CODE);
  await page.getByRole("button", { name: "Intră", exact: true }).click();
  await acceptConsent(page);
}

/** Joins a room with an invite code, from the "Intră în camera ta" page. */
export async function joinWithCode(page: Page, code: string): Promise<void> {
  const field = page.getByLabel("Codul de invitație");
  await field.fill(code);
  await page.getByRole("button", { name: "Intră cu un cod" }).click();
}

/** A student who has signed in and lives in room 204. */
export async function signInWithRoom(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await joinWithCode(page, DEMO_INVITE);
  await expect(page.getByRole("heading", { level: 1, name: /Camera 204/ })).toBeVisible();
}

/** Signs out from the header, as a student would. */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Ieși din cont" }).click();
  await page.waitForURL((url) => url.pathname === "/");
}

/** How many pixels the page scrolls sideways; 0 means it fits. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Picks a choice whose radio is visually hidden inside its label, by clicking the label. */
export async function choose(page: Page, name: string): Promise<void> {
  const label = page
    .locator("label")
    .filter({ has: page.getByRole("radio", { name, exact: true }) });
  await label.click();
  await expect(page.getByRole("radio", { name, exact: true })).toBeChecked();
}
