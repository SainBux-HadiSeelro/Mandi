import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { beforeAll, expect, it } from "vitest";
import type { Actor } from "@/server/actor";
import { cashBook, createJournal, profitReport, trialBalance, updateSettings } from "@/server/accounts-reports";
import { pool } from "@/server/db-core";
import { REPORTS, tableReport } from "@/server/reports";
import { saveMaster } from "@/server/masters";
import { finalizeSummary, saveSummaryDraft } from "@/server/summaries";
import { createMoneyVoucher } from "@/server/vouchers";
import { accountId, describeDb, makeUser } from "./support/db";

describeDb("Phase 5: accounts and extras (spec 08)", () => {
  let admin: Actor, acct: Actor, viewer: Actor, cust: number;

  beforeAll(async () => {
    admin = await makeUser("admin");
    acct = await makeUser("accountant");
    viewer = await makeUser("viewer");
    const area = await saveMaster(admin, "areas", { name: "سرگودھا" });
    cust = await saveMaster(admin, "parties", { name: "سرگودھا گاہک", is_customer: "on", area_id: String(area) });
    const sup = await saveMaster(admin, "parties", { name: "زمیندار د", is_supplier: "on" });
    const prod = await saveMaster(admin, "products", { name_ur: "کینو" });
    const s = await saveSummaryDraft(admin, {
      date: "2027-05-10", to_area_id: area, customer_id: cust, driver_freight: "9000", incentive_received: "200",
      lines: [{ product_id: prod, supplier_id: sup, qty: "40", unit_price: "300", return_rate: "10" }],
    });
    await finalizeSummary(acct, s.id);
    await createMoneyVoucher(acct, { kind: "REC", date: "2027-05-10", amount: "2000", party_id: String(cust) });
    await createMoneyVoucher(acct, { kind: "EXP", date: "2027-05-11", amount: "500", expense_account_id: String(await accountId("6110")) });
    await createMoneyVoucher(acct, { kind: "REC", date: "2027-05-12", amount: "1000", party_id: String(cust) });
  });

  it("cash-book closing balance for a day equals the opening of the next day", async () => {
    const d10 = await cashBook(acct, "2027-05-10");
    const d11 = await cashBook(acct, "2027-05-11");
    const d12 = await cashBook(acct, "2027-05-12");
    expect(d11.opening).toBe(d10.closing);
    expect(d12.opening).toBe(d11.closing);
    expect(d10.received).toBe("2200.00"); // receipt + incentive received in cash
    expect(d11.paid).toBe("500.00");
    expect(d11.rows[0]!.other).toMatch(/6110/);
  });

  it("trial balance debits equal credits for any date", async () => {
    for (const date of ["2027-05-09", "2027-05-10", "2027-05-11", "2027-12-31"]) {
      const tb = await trialBalance(acct, date);
      expect(tb.debit, date).toBe(tb.credit);
    }
  });

  it("profit report shows freight margin and net profit, expenses by account, no 6450", async () => {
    const r = await profitReport(acct, "2027-05-01", "2027-05-31", "day");
    // margin: 40×310 + 200 − 9000 − 400 = 3,200; net = margin − salary 500
    expect(r.margin).toBe("3200.00");
    expect(r.net).toBe("2700.00");
    expect(r.byAccount.find((a) => a.code === "6110")?.amount).toBe("500.00");
    expect(r.byAccount.some((a) => a.code === "6450")).toBe(false);
    expect(r.legacy6450).toBe(false);
  });

  it("journal vouchers must balance and need a party on AR/AP", async () => {
    const cash = await accountId("1004"), bank = await accountId("1010"), ar = await accountId("1040");
    await expect(createJournal(acct, { date: "2027-05-12", lines: [{ account_id: bank, debit: "100" }, { account_id: cash, credit: "90" }] })).rejects.toThrow(/not balanced/);
    await expect(createJournal(acct, { date: "2027-05-12", lines: [{ account_id: ar, debit: "100" }, { account_id: cash, credit: "100" }] })).rejects.toThrow(/party/);
    await expect(createJournal(viewer, { date: "2027-05-12", lines: [] })).rejects.toThrow(/Not allowed/);
    const v = await createJournal(acct, { date: "2027-05-12", narration: "cash to bank", lines: [{ account_id: bank, debit: "100" }, { account_id: cash, credit: "100" }] });
    expect(v.voucher_no).toMatch(/^JV-2027-\d{4}$/);
  });

  it("period lock blocks changes on or before the locked date", async () => {
    await expect(updateSettings(acct, { locked_until: "2027-05-11" })).rejects.toThrow(/Not allowed/);
    await updateSettings(admin, { firm_name_ur: "حاجی واجد علی گڈز", locked_until: "2027-05-11" });
    try {
      await expect(createMoneyVoucher(acct, { kind: "REC", date: "2027-05-11", amount: "10", party_id: String(cust) })).rejects.toThrow(/locked/);
      await expect(createMoneyVoucher(acct, { kind: "REC", date: "2027-05-12", amount: "10", party_id: String(cust) })).resolves.toBeTruthy();
    } finally {
      await updateSettings(admin, { firm_name_ur: "حاجی واجد علی گڈز", locked_until: "" });
    }
  });

  it("backup PDF report is admin-only and lists balances that match the trial balance", async () => {
    expect(REPORTS.backup.perm).toBe("admin");
    const r = (await tableReport(pool(), "backup", { as_of: "2099-12-31" }, "2099-12-31"))!;
    expect(r.title).toBe("data_backup");
    const [tb, customers, suppliers] = r.sections;
    expect(tb!.total!.debit).toBe(tb!.total!.credit);
    const ar = tb!.groups[0]!.rows.find((x) => x.code === "1040");
    const arBal = ar ? Number(ar.debit) - Number(ar.credit) : 0;
    expect(Number(customers!.total!.balance)).toBeCloseTo(arBal, 2);
    const ap = tb!.groups[0]!.rows.find((x) => x.code === "2000");
    const apBal = ap ? Number(ap.credit) - Number(ap.debit) : 0;
    expect(Number(suppliers!.total!.balance)).toBeCloseTo(apBal, 2);
    expect(r.meta.find(([k]) => k === "summaries")).toBeTruthy();
  });

  it("a nightly pg_dump backup restores into an empty database and the trial balance matches", async () => {
    let hasPgDump = true;
    try { execFileSync("pg_dump", ["--version"]); } catch { hasPgDump = false; }
    if (!hasPgDump) return;
    const url = process.env.TEST_DATABASE_URL!;
    const dir = mkdtempSync(join(tmpdir(), "mandi-bk-"));
    execFileSync("bash", ["scripts/backup.sh"], { env: { ...process.env, DATABASE_URL: url, BACKUP_DIR: dir } });
    const dump = join(dir, readdirSync(dir)[0]!);
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query("DROP DATABASE IF EXISTS mandi_restore_test");
    await admin.query("CREATE DATABASE mandi_restore_test");
    await admin.end();
    const restoreUrl = url.replace(/\/[^/]+$/, "/mandi_restore_test");
    execFileSync("pg_restore", ["--no-owner", "-d", restoreUrl, dump]);
    const r = new pg.Client({ connectionString: restoreUrl });
    await r.connect();
    const tbSql = `SELECT a.code, SUM(le.debit - le.credit)::text AS bal FROM ledger_entries le JOIN accounts a ON a.id = le.account_id GROUP BY a.code ORDER BY a.code`;
    const restored = (await r.query(tbSql)).rows;
    await r.end();
    const live = (await pool().query(tbSql)).rows;
    expect(restored).toEqual(live);
  });
});
