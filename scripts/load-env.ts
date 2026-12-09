/**
 * Reads .env from the app folder into process.env for the command-line
 * scripts (migrate, create-admin, import), so DATABASE_URL need not be set
 * by hand. Values already in the environment win. No .env is fine.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

export function loadEnv() {
  const file = join(import.meta.dirname, "..", ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}
