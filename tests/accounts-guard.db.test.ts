import { beforeAll, expect, it } from "vitest";
import type { Actor } from "@/server/actor";
import { one, pool } from "@/server/db-core";
import { saveMaster } from "@/server/masters";
import { createMoneyVoucher } from "@/server/vouchers";
import { describeDb, makeUser } from "./support/db";

describeDb("Chart of accounts guards", () => {
  let admin: Actor;
  beforeAll(async () => { admin = await makeUser("admin"); });

  const acc = async (code: string) => (await one<{ id: number; code: string; name: string; type: number; parent_id: number | null; is_control: boolean; is_cash: boolean }>(
    "SELECT id, code, name, type, parent_id, is_control, is_cash FROM accounts WHERE code = $1", [code]))!;
  const form = (a: Awaited<ReturnType<typeof acc>>, patch: Record<string, unknown>) => ({
    id: a.id, code: a.code, name: a.name, type: String(a.type), parent_id: a.parent_id ?? "", is_control: a.is_control ? "on" : "", is_cash: a.is_cash ? "on" : "", ...patch,
  });

  it("refuses a parent loop (own parent, or two accounts under each other)", async () => {
    const p = await saveMaster(admin, "accounts", { code: "6901", name: "Group G1", type: "6" });
    const ch = await saveMaster(admin, "accounts", { code: "6902", name: "Child G1", type: "6", parent_id: String(p) });
    await expect(saveMaster(admin, "accounts", form(await acc("6901"), { parent_id: String(p) }))).rejects.toThrow(/own parent/);
    await expect(saveMaster(admin, "accounts", form(await acc("6901"), { parent_id: String(ch) }))).rejects.toThrow(/loop/);
    // and in the database itself
    await expect(pool().query("UPDATE accounts SET parent_id = $1 WHERE id = $2", [ch, p])).rejects.toThrow(/parent loop/);
  });

  it("refuses changing control/cash flags on an account that has entries", async () => {
    const rent = await acc("6100");
    await createMoneyVoucher(admin, { kind: "EXP", date: "2033-01-02", amount: "100", expense_account_id: rent.id });
    await expect(saveMaster(admin, "accounts", form(rent, { is_control: "on" }))).rejects.toThrow(/flags cannot change/);
    await expect(pool().query("UPDATE accounts SET is_control = TRUE WHERE id = $1", [rent.id])).rejects.toThrow(/flags cannot change/);
    // other edits still work
    await saveMaster(admin, "accounts", form(rent, { name: "دکان کرایہ / Shop rent (edited)" }));
    expect((await acc("6100")).name).toMatch(/edited/);
  });
});
