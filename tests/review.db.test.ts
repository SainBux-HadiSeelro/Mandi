import { beforeAll, expect, it } from "vitest";
import { d } from "@/lib/rules";
import type { Actor } from "@/server/actor";
import { one, pool, q, tx } from "@/server/db-core";
import { accountIdByCode, partyBalance, postVoucher } from "@/server/ledger";
import { saveMaster, saveProductPrices } from "@/server/masters";
import { list6450, markProfitReviewed, mergeRecords, nearDuplicates, profitDiffs, reassign6450 } from "@/server/review";
import { saveSummaryDraft, finalizeSummary } from "@/server/summaries";
import { reverseVoucher } from "@/server/vouchers";
import { describeDb, makeUser } from "./support/db";

const D = "2032-06-01";

describeDb("Review screens after the migration (spec 04 §4.10)", () => {
  let admin: Actor, acct: Actor, viewer: Actor;
  let cash: number, legacy: number, rent: number, ar: number;
  let rowA: number, rowB: number, rowC: number;

  const legacyRow = async (date: string, debit: string, credit: string, memo: string) =>
    tx(async (c) => {
      const v = await postVoucher(c, {
        type: "EXP", date, narration: memo,
        lines: [
          { account_id: legacy, debit: d(debit), credit: d(credit), memo },
          { account_id: cash, debit: d(credit), credit: d(debit), memo },
        ],
      }, { userId: admin.id });
      return (await one<{ id: number }>("SELECT id FROM ledger_entries WHERE voucher_id = $1 AND account_id = $2", [v.id, legacy], c))!.id;
    });

  beforeAll(async () => {
    admin = await makeUser("admin");
    acct = await makeUser("accountant");
    viewer = await makeUser("viewer");
    cash = await accountIdByCode(pool(), "1004");
    legacy = await accountIdByCode(pool(), "6450");
    rent = await accountIdByCode(pool(), "6100");
    ar = await accountIdByCode(pool(), "1040");
    rowA = await legacyRow(D, "1500", "0", "دکان کرایہ پرانا");
    rowB = await legacyRow(D, "700", "0", "دکان کرایہ پرانا 2");
    rowC = await legacyRow("2032-06-02", "0", "2000", "پرانی وصولی");
  });

  it("lists open 6450 rows and moves them to the right account with one JV per date", async () => {
    const before = await list6450(pool(), { text: "پران" });
    expect(before.rows.map((r) => r.entry_id)).toEqual([rowA, rowB, rowC]);

    await expect(reassign6450(viewer, { entry_ids: [rowA], account_id: rent })).rejects.toThrow(/Not allowed/);
    await expect(reassign6450(acct, { entry_ids: [rowA], account_id: legacy })).rejects.toThrow(/valid account/);
    await expect(reassign6450(acct, { entry_ids: [rowC], account_id: ar })).rejects.toThrow(/party/);

    const r = await reassign6450(acct, { entry_ids: [rowA, rowB], account_id: rent });
    expect(r.vouchers).toHaveLength(1);
    const jv = await q<{ account_id: number; debit: string; credit: string }>(
      "SELECT le.account_id, le.debit, le.credit FROM ledger_entries le JOIN vouchers v ON v.id = le.voucher_id WHERE v.voucher_no = $1 ORDER BY le.id", [r.vouchers[0]]);
    expect(jv.filter((l) => l.account_id === rent).reduce((s, l) => s + Number(l.debit), 0)).toBe(2200);
    expect(jv.filter((l) => l.account_id === legacy).reduce((s, l) => s + Number(l.credit), 0)).toBe(2200);

    await expect(reassign6450(acct, { entry_ids: [rowA], account_id: rent })).rejects.toThrow(/already moved/);
    const after = await list6450(pool(), { text: "پران" });
    expect(after.rows.map((x) => x.entry_id)).toEqual([rowC]);
    // the JV's own 6450 lines are not listed as rows to review
    const all = await list6450(pool(), { text: "", open: false });
    expect(all.rows.filter((x) => x.voucher_no === r.vouchers[0])).toEqual([]);
    expect(all.rows.find((x) => x.entry_id === rowA)!.moved_to).toMatch(/^6100/);

    // a reversed move opens the row again
    const jvId = (await one<{ id: number }>("SELECT id FROM vouchers WHERE voucher_no = $1", [r.vouchers[0]]))!.id;
    await reverseVoucher(admin, jvId, "غلط کھاتہ");
    expect((await list6450(pool(), { text: "پران" })).rows.map((x) => x.entry_id)).toEqual([rowA, rowB, rowC]);
    const again = await reassign6450(acct, { entry_ids: [rowA], account_id: rent });
    expect(again.moved).toBe(1);
  });

  it("moves a credit row to a customer's khata", async () => {
    const cust = await saveMaster(admin, "parties", { name: "ریویو گاہک", is_customer: "on" });
    await reassign6450(acct, { entry_ids: [rowC], account_id: ar, party_id: cust });
    expect(await partyBalance(pool(), cust, "customer", "2032-06-30")).toBe("-2000.00");
  });

  it("finds near-duplicate names and merges a party: balance moves, drafts repoint, old one inactive", async () => {
    const area = await saveMaster(admin, "areas", { name: "میرپور خاص ریویو" });
    const area2 = await saveMaster(admin, "areas", { name: "میر پور خاص ریویو" });
    const a = await saveMaster(admin, "parties", { name: "حاجی رحیم اینڈ کو ریویو", is_customer: "on", area_id: String(area), mobile: "03001112223" });
    const b = await saveMaster(admin, "parties", { name: "حاجی رحیم ریویو", is_customer: "on", is_supplier: "on" });
    const apple = await saveMaster(admin, "products", { name_ur: "سیب ریویو" });
    await saveProductPrices(admin, [{ area_id: area2, product_id: apple, rate: "90", incentive: "0" }]);

    const pairs = await nearDuplicates(pool(), "party");
    expect(pairs.some((p) => [p.a_id, p.b_id].sort().join() === [a, b].sort().join())).toBe(true);
    expect((await nearDuplicates(pool(), "area")).some((p) => [p.a_id, p.b_id].sort().join() === [area, area2].sort().join())).toBe(true);

    // b has a posted summary (balance) and a draft
    const fin = await saveSummaryDraft(admin, { date: D, to_area_id: area, customer_id: b, driver_freight: "100",
      lines: [{ product_id: apple, supplier_id: b, qty: "10", unit_price: "90" }] });
    await finalizeSummary(acct, fin.id);
    const draft = await saveSummaryDraft(admin, { date: D, to_area_id: area2, customer_id: b, driver_freight: "100",
      lines: [{ product_id: apple, supplier_id: b, qty: "1", unit_price: "90" }] });
    const balB = await partyBalance(pool(), b, "customer");
    expect(Number(balB)).not.toBe(0);

    await expect(mergeRecords(acct, { kind: "party", from_id: b, into_id: a })).rejects.toThrow(/Not allowed/);
    const m = await mergeRecords(admin, { kind: "party", from_id: b, into_id: a });
    expect(m.voucher_no).toMatch(/^JV-/);
    expect(await partyBalance(pool(), b, "customer")).toBe("0.00");
    expect(await partyBalance(pool(), a, "customer")).toBe(balB);
    const pa = await one<{ is_supplier: boolean; mobile: string }>("SELECT is_supplier, mobile FROM parties WHERE id = $1", [a]);
    expect(pa).toEqual({ is_supplier: true, mobile: "03001112223" });
    expect(await one("SELECT active, merged_into_id FROM parties WHERE id = $1", [b])).toEqual({ active: false, merged_into_id: a });
    expect((await one<{ customer_id: number }>("SELECT customer_id FROM summaries WHERE id = $1", [draft.id]))!.customer_id).toBe(a);
    expect((await one<{ customer_id: number }>("SELECT customer_id FROM summaries WHERE id = $1", [fin.id]))!.customer_id).toBe(b); // posted stays
    await expect(mergeRecords(admin, { kind: "party", from_id: b, into_id: a })).rejects.toThrow(/Already merged/);

    // area merge carries rates and repoints the draft
    await mergeRecords(admin, { kind: "area", from_id: area2, into_id: area });
    expect((await one<{ rate: string }>("SELECT rate FROM product_prices WHERE area_id = $1 AND product_id = $2", [area, apple]))!.rate).toBe("90.00");
    expect((await one<{ to_area_id: number }>("SELECT to_area_id FROM summaries WHERE id = $1", [draft.id]))!.to_area_id).toBe(area);
  });

  it("lists summaries whose profit differs from the old PLoss and marks them checked", async () => {
    // migrated summaries carry the old PLoss in legacy_profit
    const area = await saveMaster(admin, "areas", { name: "منافع ریویو علاقہ" });
    const cust = await saveMaster(admin, "parties", { name: "منافع ریویو گاہک", is_customer: "on" });
    const s = [
      await saveSummaryDraft(admin, { date: D, to_area_id: area, customer_id: cust, driver_freight: "100" }),
      await saveSummaryDraft(admin, { date: D, to_area_id: area, customer_id: cust, driver_freight: "200" }),
    ];
    await pool().query("UPDATE summaries SET legacy_profit = profit + 50 WHERE id = $1", [s[0]!.id]);
    await pool().query("UPDATE summaries SET legacy_profit = profit WHERE id = $1", [s[1]!.id]);
    const open = await profitDiffs(pool(), { open: true });
    expect(open.rows.map((r) => r.id)).toContain(s[0]!.id);
    expect(open.rows.map((r) => r.id)).not.toContain(s[1]!.id);
    expect(open.rows.find((r) => r.id === s[0]!.id)!.diff).toBe("-50.00");
    await expect(markProfitReviewed(viewer, { summary_ids: [s[0]!.id] })).rejects.toThrow(/Not allowed/);
    expect((await markProfitReviewed(acct, { summary_ids: [s[0]!.id], note: "پرانا فارمولا" })).marked).toBe(1);
    expect((await profitDiffs(pool(), { open: true })).rows.map((r) => r.id)).not.toContain(s[0]!.id);
    expect((await profitDiffs(pool(), { open: false })).rows.find((r) => r.id === s[0]!.id)).toMatchObject({ reviewed: true, note: "پرانا فارمولا" });
  });
});
