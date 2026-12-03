import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

// Integration tests (TODO-31): the server functions against a running local Supabase, with the
// demo seed (`pnpm dlx supabase db reset`). Not part of `pnpm test:run` or CI, which have no
// database. Run with `pnpm --filter web test:integration`; the URL and the anon key come from
// apps/web/.env.local, like for `pnpm dev`.
const envFile = fileURLToPath(new URL("./.env.local", import.meta.url));
const localEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    // Supabase, never the demo data.
    env: { ...localEnv, ROOMS_DATA_SOURCE: "" } as Record<string, string>,
  },
});
