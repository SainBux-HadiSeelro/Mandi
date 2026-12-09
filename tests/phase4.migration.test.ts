import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { accessDate, migrateAccess, normName } from "../scripts/migrate-access";
import { migrate } from "../scripts/migrate";
import { describeDb } from "./support/db";

describe("migration helpers", () => {
  it("normalises Urdu names", () => {
    expect(normName("  حاجی   علی ")).toBe("حاجی علی");
    expect(normName("علي")).toBe("علی"); // Arabic yeh → Urdu yeh
    expect(normName("كمپنى")).toBe("کمپنی"); // Arabic kaf / alef maksura
    expect(normName("مہـنگا")).toBe("مہنگا"); // tatweel removed
    expect(normName(null)).toBe("");
  });
  it("reads Access dates", () => {
    expect(accessDate("01/19/26 00:00:00")).toBe("2026-01-19");
    expect(accessDate("12/3/19 14:05:00")).toBe("2019-12-03");
    expect(accessDate("7/4/1998")).toBe("1998-07-04");
    expect(accessDate("")).toBeNull();
    expect(accessDate(undefined)).toBeNull();
  });
});

/* ---------- a tiny made-up Access export (no real data) ---------- */
type Tables = Record<string, Record<string, string | number>[]>;
const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function writeExport(dir: string, tables: Tables) {
  mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(tables)) {
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const body = rows.map((r) => cols.map((c) => csvCell(r[c])).join(","));
    writeFileSync(join(dir, `${name}.csv`), [cols.join(","), ...body].join("\n") + "\n");
  }
}

function exportFor(year: "19" | "22"): Tables {
  const dt = `01/1${year === "19" ? "5" : "9"}/${year} 00:00:00`;
  const gl = (id: number, glid: string, acc: number, debit: number, credit: number, extra: Record<string, string | number> = {}) => ({
    TransactionID: id, GLID: glid, "Account ID": acc, TransactionDate: dt, Debit: debit, Credit: credit, Source: "test", Operation: "", ARAPNo: 0, ARSM: 0, GLEntry: "", ...extra,
  });
  return {
    Regions: [{ RegionID: 1, RegionName: "سندھ", SelectAR: 1, WorkDay: "" }],
    Areas: [{ AreaID: 1, RegionID: 1, Areaname: "شہر الف", SelectAR: 1 }],
    Products: [{ ProductID: 1, Code: "A", ProductUName: "شے الف", CategoryID: 0, DescrID: 0, TypeID: 1, Muqadmi: 0 }],
    Prices: [{ LineID: 1, ProductID: 1, AreaID: 1, Rate: year === "19" ? 50 : 60, Incentive: 0 }],
    "Chart of Accounts": [
      { ID: 1, Account: 1004, "Account Description": "Cash", "Sub Account": 99, "Sub Account Description": "", "Account Type": 1 },
      { ID: 2, Account: 1040, "Account Description": "AR", "Sub Account": "", "Sub Account Description": "", "Account Type": 1 },
      { ID: 3, Account: 2000, "Account Description": "AP", "Sub Account": "", "Sub Account Description": "", "Account Type": 2 },
      { ID: 4, Account: 4000, "Account Description": "Sales", "Sub Account": "", "Sub Account Description": "", "Account Type": 4 },
      { ID: 5, Account: 6100, "Account Description": "Expense", "Sub Account": "", "Sub Account Description": "", "Account Type": 6 },
      { ID: 6, Account: 7777, "Account Description": "", "Sub Account": "", "Sub Account Description": "", "Account Type": 6 }, // blank: dropped
    ],
    Customers: [{ CustomerID: 1, CompanyName: "گاہک الف", AreaID: 1, PrintAR: 1 }],
    Suppliers: [{ SupplierID: 1, CompanyName: "سپلائر ب", AreaID: 1, Return: 0, LocFreight: 0, Mazdoori: 0 }],
    Summeries: [1, 2].map((id) => ({
      SummaryID: id, SummaryDate: dt, Type_ID: 1, CustomerID: 1, ToCity: 1, DriverName: "ڈرائیور", VanNo: "abc-1", Post: id === 1 ? 1 : 0,
      PLoss: 123, DrivFreight: id === 1 ? 300 : 0, Incentive: 0, IncentiveRec: 0, VanExpense: 0, OtherExpense: 0, OtherIncome: 0, DrivPayment: 0, PreBal: 0,
    })),
    "Summary Details": [
      { LineID: 11, SummaryID: 1, ProductID: 1, SupplierID: 1, UnitPrice: 100, Quantity: 10, Return: 0, LocFreight: 0, Mazdoori: 0, Packing: 0, Incentive: 0 },
      { LineID: 12, SummaryID: 2, ProductID: 1, SupplierID: 1, UnitPrice: 80, Quantity: 5, Return: 0, LocFreight: 0, Mazdoori: 0, Packing: 0, Incentive: 0 },
      { LineID: 13, SummaryID: 99, ProductID: 1, SupplierID: 1, UnitPrice: 1, Quantity: 1, Return: 0, LocFreight: 0, Mazdoori: 0, Packing: 0, Incentive: 0 }, // orphan
    ],
    "Summary Details Sub": [
      { LineID: 11, SummaryID: 1, Quantity: 10, Bal_Quantity: 0, Transf_Quantity: 0, BataNo: "1", CustomerID: 1 },
      { LineID: 12, SummaryID: 2, Quantity: 5, Bal_Quantity: 0, Transf_Quantity: 0, BataNo: "2", CustomerID: 1 },
      { LineID: 13, SummaryID: 99, Quantity: 1, Bal_Quantity: 0, Transf_Quantity: 0, BataNo: "3", CustomerID: 1 }, // on the orphan line
    ],
    "GL TRansactions": [
      // old batch posting of summary 1
      gl(1, "B-1", 2, 1000, 0, { ARAPNo: 1, ARSM: 1 }),
      gl(2, "B-1", 4, 0, 1000, { ARSM: 1 }),
      // receipt written as two one-row vouchers (ARJ then CB)
      gl(3, "G-2", 2, 0, 400, { ARAPNo: 1, GLEntry: "ARJ" }),
      gl(4, "G-3", 1, 400, 0, { GLEntry: "CB" }),
      // expense with no other side → 9990
      gl(5, "G-4", 5, 50, 0, { GLEntry: "EXJ" }),
      gl(6, "G-5", 5, 0, 0, { GLEntry: "EXJ" }), // zero row skipped
    ],
  };
}

describeDb("Access migration (made-up export)", () => {
  const base = new URL(process.env.TEST_DATABASE_URL!);
  const dbName = `${base.pathname.slice(1)}_mig`;
  const migUrl = Object.assign(new URL(base.href), { pathname: `/${dbName}` }).href;
  const root = mkdtempSync(join(tmpdir(), "mandi-access-"));
  const dirs = { db2019: join(root, "db2019"), db2022: join(root, "db2022") };
  writeExport(dirs.db2019, exportFor("19"));
  writeExport(dirs.db2022, exportFor("22"));
  let db: pg.Client;

  beforeEach(async () => {
    await db?.end().catch(() => {});
    const admin = new pg.Client({ connectionString: base.href });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    await migrate(migUrl, () => {});
    db = new pg.Client({ connectionString: migUrl });
    await db.connect();
  }, 60_000);
  afterAll(async () => {
    await db?.end().catch(() => {});
  });

  const val = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];

  it("imports, links old postings, posts the unposted 2022 summary and passes every check", async () => {
    const res = await migrateAccess(migUrl, dirs, { postUnposted: true });
    expect(res.checks.filter((c) => !c.ok)).toEqual([]);
    expect(res.ok).toBe(true);

    expect((await val("SELECT count(*)::int n FROM summaries WHERE status = 'final'")).n).toBe(4);
    expect((await val("SELECT count(*)::int n FROM summary_lines")).n).toBe(4); // orphans dropped
    expect((await val("SELECT count(*)::int n FROM summary_line_splits")).n).toBe(4);
    // same names in both files → one party, one area, one product
    expect((await val("SELECT count(*)::int n FROM parties")).n).toBe(2);
    expect((await val("SELECT rate::text FROM product_prices")).rate).toBe("60.00"); // 2022 wins
    expect(await val("SELECT 1 x FROM accounts WHERE code = '7777'")).toBeUndefined();

    const s1 = await val("SELECT v.type, v.legacy_ref FROM summaries s JOIN vouchers v ON v.id = s.voucher_id WHERE s.summary_no = 'L22-1'");
    expect(s1).toEqual({ type: "SUM", legacy_ref: "B-1" });
    const s2 = await val("SELECT s.customer_net::text net, v.voucher_no, v.legacy_ref FROM summaries s JOIN vouchers v ON v.id = s.voucher_id WHERE s.summary_no = 'L22-2'");
    expect(s2.voucher_no).toBe("SUM-L22-2");
    expect(s2.legacy_ref).toBe("auto-2026");
    expect(await val("SELECT voucher_id FROM summaries WHERE summary_no = 'L19-2'")).toEqual({ voucher_id: null });
    expect((await val("SELECT driver_freight_zero_reason r FROM summaries WHERE summary_no = 'L22-2'")).r).toMatch(/Access/);

    // the ARJ/CB pair became one balanced receipt
    const rec = await val("SELECT v.type, count(*)::int n FROM vouchers v JOIN ledger_entries le ON le.voucher_id = v.id WHERE v.legacy_ref = 'G-2' AND v.legacy_source = 'db2022' GROUP BY v.type");
    expect(rec).toEqual({ type: "REC", n: 2 });

    // AR: 1000 + 1000 (batches) − 400 − 400 (receipts) + new posting of L22-2
    const ar = await val("SELECT sum(debit - credit)::text b FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.code = '1040'");
    expect(Number(ar.b)).toBeCloseTo(1200 + Number(s2.net), 2);
    // the two one-sided 50 expenses went to 9990
    const clr = await val("SELECT sum(credit - debit)::text b FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.code = '9990'");
    expect(clr.b).toBe("100.00");
    expect(res.report).toContain("All checks passed");
  }, 60_000);

  it("can leave unposted summaries without a voucher, and refuses a second run", async () => {
    const res = await migrateAccess(migUrl, dirs, { postUnposted: false });
    expect(res.ok).toBe(true);
    expect(await val("SELECT voucher_id, status FROM summaries WHERE summary_no = 'L22-2'")).toEqual({ voucher_id: null, status: "final" });
    expect((await val("SELECT count(*)::int n FROM vouchers WHERE legacy_ref = 'auto-2026'")).n).toBe(0);
    await expect(migrateAccess(migUrl, dirs, { postUnposted: false })).rejects.toThrow(/already has summaries/);
  }, 60_000);
});
