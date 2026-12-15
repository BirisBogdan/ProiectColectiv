import { expect, type Locator, type Page } from "@playwright/test";
import { DEMO_LOGIN_CODE } from "./dorm-helpers";

// Shared steps of the room request tests (TODO-76). The requests live in the browser's
// localStorage (features/rooms/mock/requests.ts), so one page plays every role in turn: sign out,
// sign in as someone else. When request-source.ts moves to Supabase, these tests need a source
// that still works without a database, like the dorm's NEXT_PUBLIC_DORM_DATA_SOURCE=mock.

/** The faculty admin of the demo data: FMI only. */
export const ADMIN_EMAIL = "secretariat.demo@ubbcluj.ro";

/** Monday, 7 December 2026, 10:00 in Romania: a teaching week in the demo calendar. */
const NOW = new Date("2026-12-07T08:00:00Z");
/** The Thursday of that week, more than 24 hours ahead. */
export const THURSDAY = "2026-12-10";

/**
 * The rules depend on today (24 hours ahead, classes only in teaching weeks), so the browser's
 * clock stands still. Otherwise these tests would fail in the holidays.
 */
export async function freezeClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
}

/** Fills in the login form that is already open. */
export async function fillLogin(page: Page, email: string): Promise<void> {
  await page.getByLabel("Adresa de email").fill(email);
  await page.getByRole("button", { name: "Trimite codul" }).click();
  await page.getByLabel("Codul din email").fill(DEMO_LOGIN_CODE);
  await page.getByRole("button", { name: "Intră", exact: true }).click();
}

/** Signs in and goes to `next`, a page that does not ask for the privacy consent. */
export async function signInTo(page: Page, email: string, next: string): Promise<void> {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await fillLogin(page, email);
  await page.waitForURL((url) => url.pathname === next);
}

/** The faculty admin signs in without `next` and must land on the queue. */
export async function signInAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await fillLogin(page, ADMIN_EMAIL);
  await page.waitForURL((url) => url.pathname === "/admin/requests");
  await expect(page.getByRole("heading", { level: 1, name: "Cererile de sală" })).toBeVisible();
}

export interface RequestInput {
  date?: string;
  start: string;
  end: string;
  attendees: number;
  reason: string;
}

/** Fills in the open request form and presses "Trimite cererea". */
export async function submitRequest(page: Page, input: RequestInput): Promise<void> {
  await page.getByLabel("Ziua").fill(input.date ?? THURSDAY);
  await page.getByLabel("De la").selectOption(input.start);
  await page.getByLabel("Până la").selectOption(input.end);
  await page.getByLabel("Câte persoane").fill(String(input.attendees));
  await page.getByLabel("Motivul").fill(input.reason);
  await page.getByRole("button", { name: "Trimite cererea" }).click();
}

/** Opens the form of a room, sends the request and waits for the confirmation. */
export async function sendRequest(page: Page, roomId: string, input: RequestInput): Promise<void> {
  await page.goto(`/rooms/${roomId}/request`);
  await submitRequest(page, input);
  await expect(page.getByRole("heading", { name: "Cererea a fost trimisă" })).toBeVisible();
}

/** The card or row that holds this reason: the reason is unique in each test. */
export function requestWith(page: Page, reason: string): Locator {
  return page.getByRole("main").getByRole("listitem").filter({ hasText: reason });
}
