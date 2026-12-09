import { beforeAll, expect, it } from "vitest";
import type { Actor } from "@/server/actor";
import { bardanaBalances, cancelBardanaMove, saveBardanaMove } from "@/server/bardana";
import { buildChallanVoucher, candidateSummaries, challanTotals, deleteChallanDraft, finalizeChallan, loadChallan, reverseChallan, saveChallanDraft } from "@/server/challans";
import { one, pool, q } from "@/server/db-core";
import { partyBalance } from "@/server/ledger";
import { saveMaster, saveProductPrices } from "@/server/masters";
import { tableReport } from "@/server/reports";
import { finalizeSummary, saveSummaryDraft } from "@/server/summaries";
import { describeDb, makeUser } from "./support/db";

const D = "2028-03-02";

describeDb("Phase 6: challans, bardana and the remaining reports", () => {
  let admin: Actor, acct: Actor, clerk: Actor, viewer: Actor;
  let region: number, area: number, customer: number, customer2: number, sup: number, apple: number;
  let s1: number, s2: number, s3: number;

  beforeAll(async () => {
    admin = await makeUser("admin");
    acct = await makeUser("accountant");
    clerk = await makeUser("data_entry");
    viewer = await makeUser("viewer");
    region = await saveMaster(admin, "regions", { name: "ریجن چھ", include_in_ar: "on" });
    area = await saveMaster(admin, "areas", { name: "حیدرآباد چھ", region_id: String(region) });
    customer = await saveMaster(admin, "parties", { name: "گاہک چھ الف", is_customer: "on", include_in_ar: "on", area_id: String(area), mobile: "03001234567" });
    customer2 = await saveMaster(admin, "parties", { name: "گاہک چھ ب", is_customer: "on", include_in_ar: "on", area_id: String(area) });
    sup = await saveMaster(admin, "parties", { name: "زمیندار چھ", is_supplier: "on", area_id: String(area) });
    apple = await saveMaster(admin, "products", { name_ur: "سیب چھ", code: "A6" });
    await saveProductPrices(admin, [{ area_id: area, product_id: apple, rate: "300", incentive: "4" }]);
    const mk = (c: number, van: string, qty: string) => saveSummaryDraft(clerk, {
      date: D, to_area_id: area, customer_id: c, van_no: van, driver_freight: "1000",
      lines: [{ product_id: apple, supplier_id: sup, qty, unit_price: "300", return_rate: "10", mazdoori: "2" }],
    });
    s1 = (await mk(customer, "chn-1", "10")).id;
    s2 = (await mk(customer2, "chn-1", "5")).id;
    s3 = (await mk(customer, "other-9", "1")).id;
    await finalizeSummary(acct, s1);
  });

  it("CHN voucher: driver payment, van mazdoori and other expense against cash, less what the driver handed back", () => {
    const v = buildChallanVoucher(
      { challan_no: "CH-1", date: D, driver_payment: "500", driver_received: "200", other_expense: "50", van_mazdoori: "100" },
      { cash: 1, driverFreight: 2, mazdoori: 3, otherExpense: 4 },
    );
    const by = (id: number) => v.lines.filter((l) => l.account_id === id).map((l) => [String(l.debit), String(l.credit)]);
    expect(by(2)).toEqual([["500", "0"], ["0", "200"]]);
    expect(by(3)).toEqual([["100", "0"]]);
    expect(by(4)).toEqual([["50", "0"]]);
    expect(by(1)).toEqual([["0", "450"]]);
    expect(challanTotals({ driver_payment: "500", driver_received: "200", other_expense: "50", van_mazdoori: "100" },
      [{ total_qty: "10", driver_freight: "1000", profit: "700" }, { total_qty: "5", driver_freight: "1000", profit: "300" }]))
      .toEqual({ count: 2, qty: "15.00", freight: "2000.00", summaryProfit: "1000.00", profit: "550.00" });
  });

  it("a challan takes summaries of its date, not ones already in another challan; finalize needs final summaries", async () => {
    expect((await candidateSummaries(pool(), D, "CHN", null)).map((s) => s.id).sort()).toEqual([s1, s2].sort());
    await expect(saveChallanDraft(viewer, { date: D, summary_ids: [s1] })).rejects.toThrow(/Not allowed/);
    const c = await saveChallanDraft(clerk, { date: D, van_no: "chn-1", driver_payment: "500", driver_received: "200", van_mazdoori: "100", other_expense: "50", summary_ids: [s1, s2] });
    expect(c.challan_no).toMatch(/^CH-2028-\d{4}$/);
    expect((await one<{ challan_id: number }>("SELECT challan_id FROM summaries WHERE id = $1", [s2]))!.challan_id).toBe(c.id);
    // s1 is taken now
    await expect(saveChallanDraft(clerk, { date: D, summary_ids: [s1] })).rejects.toThrow(/already in challan/);
    // wrong date
    await expect(saveChallanDraft(clerk, { id: c.id, date: "2028-03-03", summary_ids: [s1] })).rejects.toThrow(/dated/);
    await expect(finalizeChallan(clerk, c.id)).rejects.toThrow(/Not allowed/);
    await expect(finalizeChallan(acct, c.id)).rejects.toThrow(/Finalize these summaries first/);
    await finalizeSummary(acct, s2);

    const cashBefore = await one<{ b: string }>("SELECT COALESCE(sum(debit - credit),0)::text b FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.code = '1004'");
    const r = await finalizeChallan(acct, c.id);
    expect(r.voucher_no).toBe(`CHN-${c.challan_no}`);
    const cashAfter = await one<{ b: string }>("SELECT COALESCE(sum(debit - credit),0)::text b FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.code = '1004'");
    expect(Number(cashAfter!.b) - Number(cashBefore!.b)).toBe(-450);
    const ch = await loadChallan(pool(), c.id);
    expect(ch!.header.status).toBe("final");
    expect(ch!.totals.count).toBe(2);
    await expect(saveChallanDraft(clerk, { id: c.id, date: D, summary_ids: [s1] })).rejects.toThrow(/final/);

    // challan sheet report
    const sheet = await tableReport(pool(), "challan", { id: String(c.id) }, D);
    expect(sheet!.sections[0]!.groups[0]!.rows).toHaveLength(2);

    // reverse: admin only, mirror voucher, back to draft; then delete is refused (it was posted)
    await expect(reverseChallan(acct, c.id, "x")).rejects.toThrow(/Not allowed/);
    const rev = await reverseChallan(admin, c.id, "غلط رقم");
    expect(rev.voucher_no).toBe(`CHN-${c.challan_no}-R`);
    expect((await loadChallan(pool(), c.id))!.header.status).toBe("draft");
    await expect(deleteChallanDraft(clerk, c.id)).rejects.toThrow(/ever posted/);
    // finalize again gets -2
    expect((await finalizeChallan(acct, c.id)).voucher_no).toBe(`CHN-${c.challan_no}-2`);
  });

  it("an unposted challan draft can be deleted and frees its summaries", async () => {
    const c = await saveChallanDraft(clerk, { date: D, summary_ids: [s3] });
    await deleteChallanDraft(clerk, c.id);
    expect((await one<{ challan_id: number | null }>("SELECT challan_id FROM summaries WHERE id = $1", [s3]))!.challan_id).toBeNull();
    expect(await one("SELECT 1 FROM challan_summaries WHERE summary_id = $1", [s3])).toBeUndefined();
  });

  it("bardana: plain moves track balances; a rate bills the party with a BRD voucher; cancel reverses it", async () => {
    const crate = (await one<{ id: number }>("SELECT id FROM bardana_items WHERE name LIKE 'کریٹ%'"))!.id;
    const sack = (await one<{ id: number }>("SELECT id FROM bardana_items WHERE name LIKE 'بوری%'"))!.id;
    await saveBardanaMove(clerk, { date: D, party_id: customer2, direction: "out", lines: [{ item_id: crate, qty: "40" }, { item_id: sack, qty: "10" }] });
    await saveBardanaMove(clerk, { date: D, party_id: customer2, direction: "in", lines: [{ item_id: crate, qty: "15" }] });
    // data entry may not bill
    await expect(saveBardanaMove(clerk, { date: D, party_id: customer2, direction: "out", lines: [{ item_id: crate, qty: "1", rate: "100" }] })).rejects.toThrow(/Not allowed/);
    await expect(saveBardanaMove(clerk, { date: D, party_id: customer2, direction: "out", lines: [] })).rejects.toThrow(/fix the form/);

    const before = await partyBalance(pool(), customer2, "customer", D);
    const billed = await saveBardanaMove(acct, { date: D, party_id: customer2, direction: "out", lines: [{ item_id: crate, qty: "5", rate: "120" }] });
    expect(billed.voucher_no).toBe(`BRD-${billed.move_no}`);
    expect(Number(await partyBalance(pool(), customer2, "customer", D)) - Number(before)).toBe(600);
    const income = await one<{ c: string }>(
      "SELECT sum(credit - debit)::text c FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id WHERE a.code = '4050' AND v.voucher_no = $1", [billed.voucher_no]);
    expect(income!.c).toBe("600.00");

    const bal = await bardanaBalances(pool(), D, customer2);
    expect(bal.map((b) => [b.item.split(" ")[0], b.balance])).toEqual([["بوری", "10.00"], ["کریٹ", "30.00"]]);

    await expect(cancelBardanaMove(acct, billed.id, "x")).rejects.toThrow(/Not allowed/);
    await cancelBardanaMove(admin, billed.id, "غلطی");
    expect(await partyBalance(pool(), customer2, "customer", D)).toBe(before);
    const bal2 = await bardanaBalances(pool(), D, customer2);
    expect(bal2.find((b) => b.item.startsWith("کریٹ"))!.balance).toBe("25.00");
    await expect(cancelBardanaMove(admin, billed.id, "again")).rejects.toThrow(/Already cancelled/);
  });

  it("reports: receivables by area, register, unposted, rate list, labour/transport/bardana", async () => {
    const ar = await tableReport(pool(), "receivables", { as_of: D, region: String(region) }, D);
    const arRows = ar!.sections[0]!.groups.flatMap((g) => g.rows);
    expect(arRows.map((r) => r.party).sort()).toEqual(["گاہک چھ الف", "گاہک چھ ب"].sort());
    const c1 = await partyBalance(pool(), customer, "customer", D);
    expect(arRows.find((r) => r.party === "گاہک چھ الف")!.balance).toBe(c1);

    const reg = await tableReport(pool(), "register", { from: D, to: D, area: String(area) }, D);
    expect(reg!.sections[0]!.groups[0]!.rows).toHaveLength(3);
    expect(reg!.sections[0]!.total!.total_qty).toBe("16.00");

    const un = await tableReport(pool(), "unposted", { from: D, to: D }, "2028-03-12");
    const unRows = un!.sections[0]!.groups[0]!.rows;
    expect(unRows).toHaveLength(1);
    expect(unRows[0]).toMatchObject({ summary_no: expect.any(String), age: 10 });

    const rl = await tableReport(pool(), "ratelist", { area: String(area) }, D);
    expect(rl!.sections[0]!.groups[0]!.rows).toEqual([{ product: "سیب چھ", code: "A6", rate: "300.00", incentive: "4.00" }]);
    expect(await tableReport(pool(), "ratelist", { area: "" }, D)).toBeNull();

    const lab = await tableReport(pool(), "labour", { from: D, to: D }, D);
    const [maz, vans, bard] = lab!.sections;
    expect(maz!.groups[0]!.rows.find((r) => r.supplier === "زمیندار چھ")).toMatchObject({ qty: "15.00", amount: "30.00" });
    expect(vans!.groups[0]!.rows.find((r) => r.van_no === "CHN-1")).toMatchObject({ trips: 2, amount: "2000.00" });
    expect(bard!.groups[0]!.rows.length).toBeGreaterThan(0);

    const ap = await tableReport(pool(), "payables", { as_of: D }, D);
    expect(ap!.sections[0]!.groups.flatMap((g) => g.rows).some((r) => r.party === "زمیندار چھ")).toBe(true);
    expect((await q("SELECT 1 FROM vouchers v WHERE v.type = 'CHN'")).length).toBeGreaterThan(0);
  });
});
