import { beforeAll, expect, it } from "vitest";
import { login, userForToken, logout, MAX_TRIES } from "@/server/auth-core";
import { one, pool } from "@/server/db-core";
import { toResult } from "@/server/errors";
import { deleteMaster, getLineDefaults, saveMaster, saveProductPrices, saveSupplierRates, setActive, MASTER_TABLES } from "@/server/masters";
import { saveUser } from "@/server/users";
import { ROLES } from "@/lib/permissions";
import type { Actor } from "@/server/actor";
import { accountId, describeDb, makeUser } from "./support/db";

describeDb("Phase 1: foundation (spec 08)", () => {
  const users = {} as Record<(typeof ROLES)[number], Actor>;
  beforeAll(async () => {
    for (const r of ROLES) users[r] = await makeUser(r);
  });

  it("login works for the four roles and returns a 12-hour session", async () => {
    for (const r of ROLES) {
      const res = await login(users[r].username, "secret-pass-1");
      expect(res.ok, r).toBe(true);
      if (!res.ok) continue;
      expect(res.expiresAt.getTime() - Date.now()).toBeGreaterThan(11.9 * 3600_000);
      const u = await userForToken(res.token);
      expect(u?.role).toBe(r);
      await logout(res.token);
      expect(await userForToken(res.token)).toBeNull();
    }
  });

  it("wrong password is refused; 5 wrong tries lock the account for 15 minutes", async () => {
    const u = await makeUser("data_entry");
    for (let i = 1; i < MAX_TRIES; i++) expect(await login(u.username, "nope")).toMatchObject({ ok: false, error: "invalid" });
    expect(await login(u.username, "nope")).toMatchObject({ ok: false, error: "locked" });
    expect(await login(u.username, "secret-pass-1")).toMatchObject({ ok: false, error: "locked" });
    const row = await one<{ locked_until: Date }>("SELECT locked_until FROM users WHERE id = $1", [u.id]);
    const mins = (row!.locked_until.getTime() - Date.now()) / 60000;
    expect(mins).toBeGreaterThan(14);
    expect(mins).toBeLessThanOrEqual(15);
  });

  it("passwords are stored hashed", async () => {
    const r = await one<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [users.admin.id]);
    expect(r!.password_hash).toMatch(/^\$2[aby]\$12\$/);
  });

  it("a viewer is refused on every write", async () => {
    const v = users.viewer;
    const valid: Record<string, Record<string, unknown>> = {
      regions: { name: "R" }, areas: { name: "A" }, localities: { name: "L" },
      products: { name_ur: "ٹیسٹ" }, parties: { name: "P", is_customer: "on" },
      accounts: { code: "9999", name: "X", type: "6" },
    };
    for (const table of Object.keys(MASTER_TABLES) as (keyof typeof MASTER_TABLES)[]) {
      await expect(saveMaster(v, table, valid[table]), table).rejects.toThrow(/Not allowed/);
      await expect(setActive(v, table, 1, false), table).rejects.toThrow(/Not allowed/);
      await expect(deleteMaster(v, table, 1), table).rejects.toThrow(/Not allowed/);
    }
    await expect(saveProductPrices(v, [])).rejects.toThrow(/Not allowed/);
    await expect(saveSupplierRates(v, [])).rejects.toThrow(/Not allowed/);
    await expect(saveUser(v, { username: "x", name: "x", role: "viewer", password: "12345678" })).rejects.toThrow(/Not allowed/);
    await expect(getLineDefaults(v, 1, 1)).rejects.toThrow(/Not allowed/);
  });

  it("data entry can add masters but not edit them; only admin edits accounts", async () => {
    const id = await saveMaster(users.data_entry, "regions", { name: "پنجاب" });
    expect(id).toBeGreaterThan(0);
    await expect(saveMaster(users.data_entry, "regions", { id, name: "Punjab" })).rejects.toThrow(/Not allowed/);
    await saveMaster(users.accountant, "regions", { id, name: "Punjab", include_in_ar: "on" });
    expect((await one<{ name: string }>("SELECT name FROM regions WHERE id = $1", [id]))!.name).toBe("Punjab");
    await expect(saveMaster(users.accountant, "accounts", { code: "6999", name: "X", type: "6" })).rejects.toThrow(/Not allowed/);
    await saveMaster(users.admin, "accounts", { code: "6999", name: "Test expense", type: "6" });
  });

  it("parties, products, areas, regions, rates and accounts can be added and edited", async () => {
    const a = users.accountant;
    const region = await saveMaster(a, "regions", { name: "سندھ", include_in_ar: "on" });
    const area = await saveMaster(a, "areas", { name: "حیدرآباد", code: "HYD", region_id: String(region) });
    const product = await saveMaster(a, "products", { name_ur: "آم", name_en: "Mango", direction: "outgoing", muqadmi: "0" });
    const supplier = await saveMaster(a, "parties", {
      name: "زمیندار 1", is_supplier: "on", default_return_rate: "12", default_mazdoori: "3",
    });
    await saveMaster(a, "parties", { id: String(supplier), name: "زمیندار ایک", is_supplier: "on", default_return_rate: "12.50", default_mazdoori: "3" });
    await saveProductPrices(a, [{ area_id: area, product_id: product, rate: "300", incentive: "10" }]);
    await saveSupplierRates(a, [{ supplier_id: supplier, product_id: product, local_freight: "0", mazdoori: "4" }]);
    expect(await getLineDefaults(a, area, product, supplier)).toEqual({
      unit_price: "300.00", incentive: "10.00", return_rate: "12.50", local_freight: "0.00", mazdoori: "4.00",
    });
    // Data entry may not change an existing rate.
    await expect(
      saveProductPrices(users.data_entry, [{ area_id: area, product_id: product, rate: "301", incentive: "10" }]),
    ).rejects.toThrow(/Not allowed/);
  });

  it("validates input and returns field errors", async () => {
    const r = toResult(await saveMaster(users.admin, "parties", { name: "", default_mazdoori: "abc" }).catch((e) => e));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.fieldErrors ?? {})).toEqual(expect.arrayContaining(["name", "default_mazdoori"]));
    }
  });

  it("a party or product with entries cannot be deleted, only deactivated", async () => {
    const a = users.admin;
    const party = await saveMaster(a, "parties", { name: "گاہک", is_customer: "on" });
    const product = await saveMaster(a, "products", { name_ur: "کیلا" });
    const area = await saveMaster(a, "areas", { name: "ملتان" });
    await saveProductPrices(a, [{ area_id: area, product_id: product, rate: "100", incentive: "0" }]);

    // Give the party a ledger entry.
    const c = await pool().connect();
    try {
      await c.query("BEGIN");
      const v = await c.query("INSERT INTO vouchers (voucher_no, type, date) VALUES ('T-1', 'REC', '2027-01-05') RETURNING id");
      const vid = v.rows[0].id;
      await c.query("INSERT INTO ledger_entries (voucher_id, account_id, debit) VALUES ($1, $2, 500)", [vid, await accountId("1004")]);
      await c.query("INSERT INTO ledger_entries (voucher_id, account_id, party_id, credit) VALUES ($1, $2, $3, 500)", [vid, await accountId("1040"), party]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }

    for (const [table, id] of [["parties", party], ["products", product], ["areas", area]] as const) {
      const err = await deleteMaster(a, table, id).catch((e) => e);
      const r = toResult(err);
      expect(r.ok, table).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/deactivate/);
      await setActive(a, table, id, false);
      expect((await one<{ active: boolean }>(`SELECT active FROM ${table} WHERE id = $1`, [id]))!.active).toBe(false);
    }

    // An unused record can be deleted.
    const unused = await saveMaster(a, "localities", { name: "خالی" });
    await deleteMaster(a, "localities", unused);
    expect(await one("SELECT 1 FROM localities WHERE id = $1", [unused])).toBeUndefined();
  });

  it("every write is in the audit log with before and after values", async () => {
    const id = await saveMaster(users.accountant, "localities", { name: "پرانا" });
    await saveMaster(users.accountant, "localities", { id: String(id), name: "نیا" });
    const rows = await pool().query(
      "SELECT action, user_id, before_json, after_json FROM audit_log WHERE table_name = 'localities' AND record_id = $1 ORDER BY id",
      [id],
    );
    expect(rows.rows.map((r) => r.action)).toEqual(["create", "update"]);
    expect(rows.rows[1].user_id).toBe(users.accountant.id);
    expect(rows.rows[1].before_json.name).toBe("پرانا");
    expect(rows.rows[1].after_json.name).toBe("نیا");
  });

  it("admin manages users; passwords never appear in the audit log", async () => {
    const id = await saveUser(users.admin, { username: "clerk1", name: "Clerk", role: "data_entry", active: "on", password: "long-enough-1" });
    expect((await login("clerk1", "long-enough-1")).ok).toBe(true);
    await saveUser(users.admin, { id: String(id), username: "clerk1", name: "Clerk", role: "viewer", active: "on", password: "" });
    expect((await login("clerk1", "long-enough-1")).ok).toBe(true);
    const logs = await pool().query("SELECT after_json::text AS j FROM audit_log WHERE table_name = 'users' AND record_id = $1", [id]);
    for (const l of logs.rows) expect(String(l.j)).not.toMatch(/password_hash/);
  });

  it("owner picks exactly which options a user gets; changes apply on the next request", async () => {
    const id = await saveUser(users.admin, { username: "clerk2", name: "Clerk 2", role: "data_entry", active: "on", password: "long-enough-2", perms: ["reports.all"] });
    const res = await login("clerk2", "long-enough-2");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const u = (await userForToken(res.token))!;
    expect(u.perms).toEqual(["reports.all"]);
    await expect(saveMaster(u, "regions", { name: "Nope" })).rejects.toThrow(/Not allowed/);
    await saveUser(users.admin, { id: String(id), username: "clerk2", name: "Clerk 2", role: "data_entry", active: "on", password: "", perms: ["masters.view", "masters.add"] });
    const u2 = (await userForToken(res.token))!;
    expect(await saveMaster(u2, "regions", { name: "Allowed now" })).toBeGreaterThan(0);
    await expect(saveUser(users.admin, { id: String(id), username: "clerk2", name: "Clerk 2", role: "data_entry", active: "on", password: "", perms: ["admin"] })).rejects.toThrow();
    // An owner account never stores a list: it always has full access.
    await saveUser(users.admin, { id: String(id), username: "clerk2", name: "Clerk 2", role: "admin", active: "on", password: "", perms: [] });
    expect((await one<{ permissions: string[] | null }>("SELECT permissions FROM users WHERE id = $1", [id]))!.permissions).toBeNull();
  });
});
