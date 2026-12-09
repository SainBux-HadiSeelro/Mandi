import { describe, expect, it } from "vitest";
import { can, ROLES, requirePermission, type Permission } from "@/lib/permissions";

// Spec 02 §2.10 table, row by row.
const EXPECTED: Record<Permission, string[]> = {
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

describe("permissions (2.10)", () => {
  for (const [perm, roles] of Object.entries(EXPECTED)) {
    it(perm, () => {
      for (const r of ROLES) expect(can(r, perm as Permission), `${r} ${perm}`).toBe(roles.includes(r));
    });
  }
  it("viewer has no write permission at all", () => {
    const writes: Permission[] = ["masters.add", "masters.edit", "summary.draft", "summary.finalize", "reverse", "vouchers.write", "accounts.edit", "admin"];
    for (const p of writes) expect(() => requirePermission("viewer", p)).toThrow(/Not allowed/);
  });
  it("no role means no access", () => {
    expect(can(null, "masters.view")).toBe(false);
  });
});
