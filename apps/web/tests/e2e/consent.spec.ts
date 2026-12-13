import { expect, test } from "@playwright/test";
import { horizontalOverflow, signIn, signInWithRoom, studentEmail } from "./dorm-helpers";

// TODO-65: the consent page and "Șterge-mi contul", on the demo data.

test("a new account accepts the policy once, then goes straight to the dorm", async ({ page }) => {
  await signIn(page, studentEmail("e2e.consent")); // fails unless /consent comes first
  await page.goto("/dorm");
  await expect(page.getByRole("heading", { level: 1, name: "Intră în camera ta" })).toBeVisible();
  await page.goto("/consent?next=/dorm/laundry");
  await expect(page).toHaveURL(/\/dorm\/laundry$/);
});

test("deleting the account needs the word, signs out and starts from zero", async ({ page }) => {
  const email = studentEmail("e2e.delete");
  await signInWithRoom(page, email);
  await page.getByRole("link", { name: "Contul meu" }).click();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText(/Versiunea .+, acceptată pe/)).toBeVisible();

  await page.getByRole("button", { name: "Șterge-mi contul" }).click();
  const confirm = page.getByRole("button", { name: "Șterge definitiv" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/ca să confirmi/).fill("STERGE");
  await confirm.click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByText("Contul tău a fost șters.")).toBeVisible();

  await page.goto("/dorm");
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email); // a new account: the policy again, and no room
  await expect(page.getByRole("heading", { level: 1, name: "Intră în camera ta" })).toBeVisible();
});

test("the policy is public, and the account page fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: /Politica/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
  await signIn(page, studentEmail("e2e.narrow.account"));
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { level: 1, name: "Contul meu" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
});
