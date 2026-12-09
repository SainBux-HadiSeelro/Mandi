import { beforeAll, expect, it } from "vitest";
import { d, SUMMARY_ACCOUNT_CODES } from "@/lib/rules";
import type { Actor } from "@/server/actor";
import { one, pool, q } from "@/server/db-core";
import { partyBalance } from "@/server/ledger";
import { getLineDefaults, saveMaster, saveProductPrices, saveSupplierRates } from "@/server/masters";
import {
  deleteSummaryDraft,
  finalizeSummariesForDate,
  finalizeSummary,
  loadSummary,
  reverseSummary,
  saveSummaryDraft,
} from "@/server/summaries";
import { accountId, describeDb, makeUser } from "./support/db";

describeDb("Phase 2: summaries and posting (spec 08)", () => {
  let admin: Actor, acct: Actor, clerk: Actor, viewer: Actor;
  let area: number, customer: number, sup1: number, sup2: number, mango: number, potato: number;

  beforeAll(async () => {
    admin = await makeUser("admin");
    acct = await makeUser("accountant");
    clerk = await makeUser("data_entry");
    viewer = await makeUser("viewer");
    area = await saveMaster(admin, "areas", { name: "کراچی", code: "KHI" });
    customer = await saveMaster(admin, "parties", { name: "کراچی گاہک", is_customer: "on", area_id: String(area) });
    sup1 = await saveMaster(admin, "parties", { name: "زمیندار الف", is_supplier: "on", default_return_rate: "11.50" });
    sup2 = await saveMaster(admin, "parties", { name: "زمیندار ب", is_supplier: "on", default_return_rate: "5", default_mazdoori: "2" });
    mango = await saveMaster(admin, "products", { name_ur: "آم سندھڑی" });
    potato = await saveMaster(admin, "products", { name_ur: "آلو بوری" });
    await saveProductPrices(admin, [
      { area_id: area, product_id: mango, rate: "334.60", incentive: "5" },
      { area_id: area, product_id: potato, rate: "250", incentive: "0" },
    ]);
    await saveSupplierRates(admin, [{ supplier_id: sup2, product_id: potato, local_freight: "1", mazdoori: "3" }]);
  });

  const old2715 = () => ({
    date: "2027-01-10",
    to_area_id: area,
    customer_id: customer,
    van_no: "lec-1234",
    driver_freight: "34610",
    lines: [{ product_id: mango, supplier_id: sup1, qty: "100", unit_price: "334.60", return_rate: "11.50" }],
  });

  it("computeSummary gives profit −1,150 for the old summary 2715 inputs (stored on save)", async () => {
    const { id, summary_no } = await saveSummaryDraft(clerk, old2715());
    expect(summary_no).toMatch(/^2027-\d{4}$/);
    const s = await one<Record<string, string>>("SELECT * FROM summaries WHERE id = $1", [id]);
    expect(s).toMatchObject({ sale_total: "34610.00", cost_total: "1150.00", customer_net: "0.00", profit: "-1150.00", van_no: "LEC-1234", status: "draft" });
  });

  it("the server recomputes totals and ignores totals sent by the screen", async () => {
    const { id } = await saveSummaryDraft(clerk, { ...old2715(), profit: "999999", sale_total: "1" });
    expect((await one<{ profit: string }>("SELECT profit FROM summaries WHERE id = $1", [id]))!.profit).toBe("-1150.00");
  });

  it("picking a product fills rate, incentive, return, local freight and mazdoori from the rate tables", async () => {
    expect(await getLineDefaults(clerk, area, potato, sup2)).toEqual({
      unit_price: "250.00", incentive: "0.00", return_rate: "5.00", local_freight: "1.00", mazdoori: "3.00",
    });
    expect(await getLineDefaults(clerk, area, mango, sup1)).toMatchObject({ unit_price: "334.60", incentive: "5.00", return_rate: "11.50" });
  });

  it("finalizing writes exactly one balanced SUM voucher; revenue minus cost lines equals profit", async () => {
    const { id, summary_no } = await saveSummaryDraft(clerk, {
      date: "2027-01-11", to_area_id: area, customer_id: customer,
      driver_freight: "20000", incentive_paid: "500", incentive_received: "300", van_expense: "200", other_expense: "100", other_income: "50",
      driver_payment: "5000",
      lines: [
        { product_id: mango, supplier_id: sup1, qty: "50", unit_price: "400", return_rate: "10" },
        { product_id: potato, supplier_id: sup2, qty: "30", unit_price: "250", return_rate: "5", mazdoori: "2", splits: [{ customer_id: customer, qty: "10", bata_no: "B1" }] },
      ],
      transfers: [{ serial: "T-1", from_party_id: customer, qty: "5", freight: "1000", return_amount: "40" }],
    });
    await expect(finalizeSummary(clerk, id)).rejects.toThrow(/Not allowed/);
    const r = await finalizeSummary(acct, id);
    expect(r.voucher_no).toBe(`SUM-${summary_no}`);
    expect(r.profit).toBe("8010.00");

    const vs = await q<{ id: number }>("SELECT id FROM vouchers WHERE source_summary_id = $1", [id]);
    expect(vs).toHaveLength(1);
    const lines = await q<{ code: string; debit: string; credit: string; party_id: number | null }>(
      `SELECT a.code, le.debit, le.credit, le.party_id FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE le.voucher_id = $1`,
      [vs[0]!.id],
    );
    const dr = lines.reduce((s, l) => s.plus(l.debit), d(0));
    const cr = lines.reduce((s, l) => s.plus(l.credit), d(0));
    expect(dr.toFixed(2)).toBe(cr.toFixed(2));
    const revenue = ["4000", "4005", "4006"];
    const cost = ["4030", "4010", "4020", "10000", "10050", "10060", "10070", "10080"];
    let p = d(0);
    for (const l of lines) {
      if (revenue.includes(l.code)) p = p.plus(l.credit).minus(l.debit);
      if (cost.includes(l.code)) p = p.minus(l.debit).plus(l.credit);
    }
    expect(p.toFixed(2)).toBe("8010.00");
    // Wapsi goes to each supplier in AP.
    const ap = lines.filter((l) => l.code === SUMMARY_ACCOUNT_CODES.ap);
    expect(new Set(ap.map((l) => l.party_id))).toEqual(new Set([sup1, sup2]));
    const s = await loadSummary(pool(), id);
    expect(s!.header.status).toBe("final");
    expect(s!.lines[1]!.splits).toEqual([{ customer_id: customer, qty: "10.00", bata_no: "B1" }]);
  });

  it("an unbalanced voucher is rejected by the database, not only by the app", async () => {
    const c = await pool().connect();
    try {
      await c.query("BEGIN");
      const v = await c.query("INSERT INTO vouchers (voucher_no, type, date) VALUES ('JV-TEST-1', 'JV', '2027-01-12') RETURNING id");
      await c.query("INSERT INTO ledger_entries (voucher_id, account_id, debit) VALUES ($1, $2, 100)", [v.rows[0].id, await accountId("1004")]);
      await c.query("INSERT INTO ledger_entries (voucher_id, account_id, credit) VALUES ($1, $2, 99)", [v.rows[0].id, await accountId("6100")]);
      await expect(c.query("COMMIT")).rejects.toThrow(/not balanced/);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
    expect(await one("SELECT 1 FROM vouchers WHERE voucher_no = 'JV-TEST-1'")).toBeUndefined();
  });

  it("the database rejects AR/AP lines without a party, and changes to posted ledger rows", async () => {
    const c = await pool().connect();
    try {
      await c.query("BEGIN");
      const v = await c.query("INSERT INTO vouchers (voucher_no, type, date) VALUES ('JV-TEST-2', 'JV', '2027-01-12') RETURNING id");
      await expect(
        c.query("INSERT INTO ledger_entries (voucher_id, account_id, debit) VALUES ($1, $2, 100)", [v.rows[0].id, await accountId("1040")]),
      ).rejects.toThrow(/party is required/);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    await expect(pool().query("UPDATE ledger_entries SET debit = debit + 1 WHERE id = (SELECT min(id) FROM ledger_entries WHERE debit > 0)")).rejects.toThrow(/cannot be changed/);
    await expect(pool().query("DELETE FROM ledger_entries WHERE id = (SELECT min(id) FROM ledger_entries)")).rejects.toThrow(/cannot be changed/);
  });

  it("a final summary cannot be edited; reverse creates a mirror voucher and the customer's balance returns", async () => {
    const before = await partyBalance(pool(), customer, "customer");
    const input = { ...old2715(), date: "2027-01-13", driver_freight: "30000" };
    const { id, summary_no } = await saveSummaryDraft(clerk, input);
    await finalizeSummary(acct, id);
    const after = await partyBalance(pool(), customer, "customer");
    expect(d(after).minus(before).toFixed(2)).toBe("4610.00"); // 34,610 − 30,000

    await expect(saveSummaryDraft(admin, { ...input, id })).rejects.toThrow(/cannot be edited/);
    await expect(pool().query("UPDATE summaries SET driver_freight = 1 WHERE id = $1", [id])).rejects.toThrow(/cannot be edited/);
    await expect(pool().query("DELETE FROM summary_lines WHERE summary_id = $1", [id])).rejects.toThrow(/final/);

    await expect(reverseSummary(acct, id, "wrong qty")).rejects.toThrow(/Not allowed/);
    await expect(reverseSummary(admin, id, " ")).rejects.toThrow(/reason/);
    const r = await reverseSummary(admin, id, "wrong qty");
    expect(r.voucher_no).toBe(`SUM-${summary_no}-R`);
    expect(await partyBalance(pool(), customer, "customer")).toBe(before);
    const s = await one<{ status: string; voucher_id: number | null }>("SELECT status, voucher_id FROM summaries WHERE id = $1", [id]);
    expect(s).toEqual({ status: "draft", voucher_id: null });
    // The original voucher stays.
    expect(await one("SELECT 1 FROM vouchers WHERE voucher_no = $1", [`SUM-${summary_no}`])).toBeTruthy();

    // Edit and post again: a new voucher number.
    await saveSummaryDraft(clerk, { ...input, id, driver_freight: "31000" });
    const again = await finalizeSummary(acct, id);
    expect(again.voucher_no).toBe(`SUM-${summary_no}-2`);
    expect(d(await partyBalance(pool(), customer, "customer")).minus(before).toFixed(2)).toBe("3610.00");
    await expect(deleteSummaryDraft(admin, id)).rejects.toThrow();
  });

  it("finalize is refused when driver freight is 0 and no reason is given", async () => {
    const { id } = await saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-14", driver_freight: "" });
    await expect(finalizeSummary(acct, id)).rejects.toThrow(/reason/);
    await saveSummaryDraft(clerk, { ...old2715(), id, date: "2027-01-14", driver_freight: "0", driver_freight_zero_reason: "own van" });
    await expect(finalizeSummary(acct, id)).resolves.toMatchObject({ profit: "33460.00" });
  });

  it("finalize all drafts for a date gives each summary its own voucher and reports errors per summary", async () => {
    const a = await saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-15" });
    const b = await saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-15", driver_freight: "0" });
    const c = await saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-15", driver_freight: "34000" });
    const res = await finalizeSummariesForDate(acct, "2027-01-15");
    expect(res.map((r) => [r.id, r.ok])).toEqual([[a.id, true], [b.id, false], [c.id, true]]);
    const n = await one<{ n: number }>("SELECT count(DISTINCT id)::int AS n FROM vouchers WHERE source_summary_id = ANY($1)", [[a.id, c.id]]);
    expect(n!.n).toBe(2);
  });

  it("viewer cannot draft; data entry cannot finalize or reverse", async () => {
    await expect(saveSummaryDraft(viewer, old2715())).rejects.toThrow(/Not allowed/);
    await expect(finalizeSummariesForDate(clerk, "2027-01-15")).rejects.toThrow(/Not allowed/);
    await expect(reverseSummary(clerk, 1, "x")).rejects.toThrow(/Not allowed/);
  });

  it("the period lock blocks saving and finalizing on or before the locked date", async () => {
    const { id } = await saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-05" });
    await pool().query("UPDATE settings SET locked_until = '2027-01-05' WHERE id = 1");
    try {
      await expect(finalizeSummary(acct, id)).rejects.toThrow(/locked/);
      await expect(saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-04" })).rejects.toThrow(/locked/);
      await expect(saveSummaryDraft(clerk, { ...old2715(), date: "2027-01-06" })).resolves.toBeTruthy();
    } finally {
      await pool().query("UPDATE settings SET locked_until = NULL WHERE id = 1");
    }
  });

  it("summary numbers run per year; every summary write is audited", async () => {
    const a = await saveSummaryDraft(clerk, { ...old2715(), date: "2028-02-01" });
    expect(a.summary_no).toBe("2028-0001");
    const logs = await q<{ action: string }>("SELECT action FROM audit_log WHERE table_name = 'summaries' AND record_id = $1", [a.id]);
    expect(logs.map((l) => l.action)).toEqual(["create"]);
  });
});
