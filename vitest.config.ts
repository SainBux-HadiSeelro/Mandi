import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Database tests run when TEST_DATABASE_URL is set; the database is wiped and migrated first.
const testDb = process.env.TEST_DATABASE_URL ?? "";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/support/empty.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: ["tests/support/global-setup.ts"],
    env: { DATABASE_URL: testDb },
  },
});
