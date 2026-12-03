import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    // The unit tests read the demo data of features/rooms/data/, not Supabase (TODO-31,
    // features/rooms/server/source.ts). supabase-source.test.ts tests the Supabase side with a fake client.
    env: { ROOMS_DATA_SOURCE: "demo" },
  },
});
