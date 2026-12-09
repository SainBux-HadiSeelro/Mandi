import { describe } from "vitest";
import { hashPassword } from "@/server/auth-core";
import type { Actor } from "@/server/actor";
import { one, pool } from "@/server/db-core";
import type { Role } from "@/lib/permissions";

export const hasDb = !!process.env.TEST_DATABASE_URL;
export const describeDb = describe.skipIf(!hasDb);

let n = 0;
/** Creates a user with the role and returns it as an Actor. */
export async function makeUser(role: Role, password = "secret-pass-1"): Promise<Actor> {
  n += 1;
  const username = `${role}_${Date.now()}_${n}`;
  const u = await one<{ id: number }>(
    "INSERT INTO users (username, name, password_hash, role) VALUES ($1, $4, $2, $3) RETURNING id",
    [username, await hashPassword(password), role, username],
  );
  return { id: u!.id, role, name: username, username };
}

export async function accountId(code: string): Promise<number> {
  return (await one<{ id: number }>("SELECT id FROM accounts WHERE code = $1", [code]))!.id;
}

export { pool };
