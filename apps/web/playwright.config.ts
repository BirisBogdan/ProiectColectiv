import { defineConfig, devices } from "@playwright/test";

// A port of its own, so a `pnpm dev` already running on 3000 is never mistaken for the
// app under test.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // No retries: a test that only passes on the second try is a bug to fix, not to hide.
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  // The production build, as users get it. Locally, a server already on 3100 is reused.
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    // The demo data of features/rooms/data/, not Supabase: CI has no database (TODO-31).
    env: { ROOMS_DATA_SOURCE: "demo" },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
