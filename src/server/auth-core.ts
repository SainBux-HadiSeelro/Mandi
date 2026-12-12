/**
 * Login, sessions and lockout. Spec 02 §2.10: hashed passwords (bcrypt),
 * 12-hour sessions, 15-minute lock after 5 wrong tries.
 */
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { ROLES, type Role } from "@/lib/permissions";
import { audit } from "./audit";
import type { Actor } from "./actor";
import { one, pool, tx } from "./db-core";

export const SESSION_HOURS = 12;
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= bcrypt.hash("not-a-password", 12));

export function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 12);
}

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; user: Actor }
  | { ok: false; error: "invalid" | "locked"; lockedUntil?: Date };

export async function login(username: string, password: string): Promise<LoginResult> {
  return tx(async (c) => {
    const u = await one<{
      id: number; username: string; name: string; password_hash: string; role: Role; permissions: string[] | null;
      active: boolean; failed_logins: number; locked_until: Date | null;
    }>("SELECT * FROM users WHERE lower(username) = lower($1) FOR UPDATE", [username.trim()], c);
    if (!u || !u.active) {
      await bcrypt.compare(password, await dummyHash()); // same timing as a real check
      return { ok: false, error: "invalid" } as const;
    }
    if (u.locked_until && u.locked_until > new Date()) {
      return { ok: false, error: "locked", lockedUntil: u.locked_until } as const;
    }
    if (!(await bcrypt.compare(password, u.password_hash))) {
      const tries = u.failed_logins + 1;
      const lock = tries >= MAX_TRIES ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await c.query("UPDATE users SET failed_logins = $2, locked_until = $3 WHERE id = $1", [
        u.id, lock ? 0 : tries, lock,
      ]);
      return lock ? ({ ok: false, error: "locked", lockedUntil: lock } as const) : ({ ok: false, error: "invalid" } as const);
    }
    await c.query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [u.id]);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000);
    await c.query("INSERT INTO sessions (token_hash, user_id, expires_at, created_by) VALUES ($1, $2, $3, $2)", [
      hashToken(token), u.id, expiresAt,
    ]);
    await audit(c, u.id, "login", "users", u.id);
    return { ok: true, token, expiresAt, user: { id: u.id, role: u.role, name: u.name, username: u.username, perms: u.permissions } } as const;
  });
}

export async function userForToken(token: string | undefined | null): Promise<Actor | null> {
  if (!token) return null;
  const u = await one<Actor>(
    `SELECT u.id, u.role, u.name, u.username, u.permissions AS perms FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [hashToken(token)],
  );
  return u && ROLES.includes(u.role) ? u : null;
}

export async function logout(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await pool().query("DELETE FROM sessions WHERE token_hash = $1 OR expires_at < now()", [hashToken(token)]);
}
