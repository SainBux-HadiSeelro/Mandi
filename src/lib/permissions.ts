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

/** Everything the owner can hand out to another user ("admin" stays with admins only). */
export const GRANTABLE = (Object.keys(MATRIX) as Permission[]).filter((p) => p !== "admin");
export type Grantable = Exclude<Permission, "admin">;

/** A role alone, or a user with an optional per-user permission list chosen by the owner. */
export type Who = Role | { role: Role; perms?: readonly string[] | null } | undefined | null;

/** The role's default permissions (used to pre-fill the user form). */
export function roleDefaults(role: Role): Grantable[] {
  return GRANTABLE.filter((p) => MATRIX[p].includes(role)) as Grantable[];
}

/**
 * Admins (the owner) can do everything. Other users get the list the owner
 * picked for them, or their role's defaults when no list was saved.
 */
export function can(who: Who, p: Permission): boolean {
  if (!who) return false;
  const role = typeof who === "string" ? who : who.role;
  if (role === "admin") return true;
  if (p === "admin") return false;
  const perms = typeof who === "string" ? null : who.perms;
  return Array.isArray(perms) ? perms.includes(p) : MATRIX[p].includes(role);
}

/** Main pages in sidebar order, with the permission each one needs. */
export const PAGES: { href: string; perm: Permission }[] = [
  { href: "/dashboard", perm: "summary.view" },
  { href: "/summaries", perm: "summary.view" },
  { href: "/parties", perm: "masters.view" },
  { href: "/cashbook", perm: "reports.all" },
  { href: "/reports", perm: "reports.bills" },
];

/** Where a user lands after login: the first page they are allowed to open. */
export function homeFor(who: Who): string | null {
  return PAGES.find((p) => can(who, p.perm))?.href ?? null;
}

export class ForbiddenError extends Error {
  constructor(public permission: Permission) {
    super(`Not allowed: ${permission}`);
    this.name = "ForbiddenError";
  }
}

export function requirePermission(who: Who, p: Permission): void {
  if (!can(who, p)) throw new ForbiddenError(p);
}
