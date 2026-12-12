/** Users and roles (Admin only). Spec 05 §5.2. */
import { z } from "zod";
import { GRANTABLE, ROLES, requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zBool, zId, zRequiredText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { hashPassword } from "./auth-core";
import { one, q, tx } from "./db-core";
import { AppError } from "./errors";

const pw = z.string().min(8, "کم از کم 8 حروف / At least 8 characters").max(200);

export const userSchema = z.object({
  id: zId(),
  username: zRequiredText(50).pipe(z.string().regex(/^[a-zA-Z0-9_.-]+$/, "صرف انگریزی حروف اور ہندسے / Letters and digits only")),
  name: zRequiredText(100),
  role: z.enum(ROLES),
  active: zBool(),
  password: z.preprocess((v) => (v === "" ? undefined : v), pw.optional()),
  /** Options the owner allows for this user. Ignored for admins, who can do everything. */
  perms: z.array(z.enum(GRANTABLE as [string, ...string[]])).optional(),
});

const safe = (u: Record<string, unknown> | undefined) => {
  if (!u) return u;
  const { password_hash: _ignored, ...rest } = u;
  return rest;
};

export async function saveUser(actor: Actor, input: unknown): Promise<number> {
  requirePermission(actor, "admin");
  const r = userSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const u = r.data;
  // Admins (owners) always have every permission; others get exactly what was ticked
  // (no list at all means "use the role's defaults").
  const perms = u.role === "admin" || !u.perms ? null : [...new Set(u.perms)];
  return tx(async (c) => {
    if (u.id) {
      const before = await one("SELECT * FROM users WHERE id = $1 FOR UPDATE", [u.id], c);
      if (!before) throw new AppError("صارف نہیں ملا / User not found");
      if (u.id === actor.id && (u.role !== "admin" || !u.active)) {
        throw new AppError("اپنا ایڈمن کردار ختم نہیں کر سکتے / You cannot remove your own admin access");
      }
      const after = await one(
        `UPDATE users SET username = $2, name = $3, role = $4, active = $5, permissions = $7,
           password_hash = COALESCE($6, password_hash),
           failed_logins = CASE WHEN $6::text IS NULL THEN failed_logins ELSE 0 END,
           locked_until  = CASE WHEN $6::text IS NULL THEN locked_until ELSE NULL END
         WHERE id = $1 RETURNING *`,
        [u.id, u.username, u.name, u.role, u.active, u.password ? await hashPassword(u.password) : null, perms],
        c,
      );
      if (u.password || !u.active) await c.query("DELETE FROM sessions WHERE user_id = $1", [u.id]);
      await audit(c, actor.id, "update", "users", u.id, safe(before), safe(after));
      return u.id;
    }
    if (!u.password) throw new AppError("پاس ورڈ ضروری ہے / Password is required", { password: "Required" });
    const after = await one<{ id: number }>(
      "INSERT INTO users (username, name, role, active, password_hash, created_by, permissions) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [u.username, u.name, u.role, u.active, await hashPassword(u.password), actor.id, perms],
      c,
    );
    await audit(c, actor.id, "create", "users", after!.id, null, safe(after));
    return after!.id;
  });
}

export async function listUsers(actor: Actor) {
  requirePermission(actor, "admin");
  return q<{ id: number; username: string; name: string; role: string; active: boolean; locked_until: Date | null; permissions: string[] | null }>(
    "SELECT id, username, name, role, active, locked_until, permissions FROM users ORDER BY role <> 'admin', username",
  );
}
