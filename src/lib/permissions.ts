/**
 * Roles and permissions. Spec 02, section 2.10. Checked on the server for
 * every read and write; the UI only uses these to hide buttons.
 */
export const ROLES = ["admin", "accountant", "data_entry", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "masters.view"
  | "masters.add"
  | "masters.edit"
  | "summary.view"
  | "summary.draft"
  | "summary.finalize"
  | "reverse"
  | "vouchers.write"
  | "accounts.edit"
  | "reports.all"
  | "reports.bills"
  | "admin";

const MATRIX: Record<Permission, readonly Role[]> = {
  "masters.view": ["admin", "accountant", "data_entry", "viewer"],
  "masters.add": ["admin", "accountant", "data_entry"],
  "masters.edit": ["admin", "accountant"],
  "summary.view": ["admin", "accountant", "data_entry", "viewer"],
  "summary.draft": ["admin", "accountant", "data_entry"],
  "summary.finalize": ["admin", "accountant"],
  reverse: ["admin"],
  "vouchers.write": ["admin", "accountant"],
  "accounts.edit": ["admin"],
  "reports.all": ["admin", "accountant", "viewer"],
  "reports.bills": ["admin", "accountant", "data_entry", "viewer"],
  admin: ["admin"],
};

export function can(role: Role | undefined | null, p: Permission): boolean {
  return !!role && MATRIX[p].includes(role);
}

export class ForbiddenError extends Error {
  constructor(public permission: Permission) {
    super(`Not allowed: ${permission}`);
    this.name = "ForbiddenError";
  }
}

export function requirePermission(role: Role | undefined | null, p: Permission): void {
  if (!can(role, p)) throw new ForbiddenError(p);
}
