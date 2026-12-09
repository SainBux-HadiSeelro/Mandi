import { beforeAll, expect, it } from "vitest";
import { d } from "@/lib/rules";
import type { Actor } from "@/server/actor";
import { pool, q } from "@/server/db-core";
import { partyBalance } from "@/server/ledger";
import { saveMaster } from "@/server/masters";
import { mandiCopy, waybill, zamindarCopy } from "@/server/reports";
import { signShare, verifyShare } from "@/server/share";
import { statement } from "@/server/statements";
import { finalizeSummary, saveSummaryDraft } from "@/server/summaries";
import { createMoneyVoucher, reverseVoucher } from "@/server/vouchers";
import { whatsappLink } from "@/server/dashboard";
import { accountId, describeDb, makeUser } from "./support/db";

describeDb("Phase 3: bills and khata (spec 08)", () => {
  let admin: Actor, acct: Actor, clerk: Actor;
  let area: number, cust: number, sup: number, prod: number, summaryId: number;

  beforeAll(async () => {
    admin = await makeUser("admin");
    acct = await makeUser("accountant");
    clerk = await makeUser("data_entry");
    area = await saveMaster(admin, "areas", { name: "فیصل آباد" });
    cust = await saveMaster(admin, "parties", { name: "فیصل آباد گاہک", is_customer: "on", area_id: String(area), whatsapp: "0300-1234567" });
    sup = await saveMaster(admin, "parties", { name: "زمیندار ج", is_supplier: "on" });
    prod = await saveMaster(admin, "products", { name_ur: "مالٹا" });
    const s = await saveSummaryDraft(clerk, {
      date: "2027-03-01", to_area_id: area, customer_id: cust, driver_freight: "8000", ontime_incentive: "500",
      lines: [
        { product_id: prod, supplier_id: sup, qty: "40", unit_price: "300", return_rate: "10", mazdoori: "2.5" },
        { product_id: prod, supplier_id: sup, qty: "10", unit_price: "300", return_rate: "10" },
      ],
    });
    summaryId = s.id;
    await finalizeSummary(acct, summaryId);
  });

  it("waybill: totals, previous and new balance, amount in Urdu words", async () => {
    const w = (await waybill(pool(), summaryId))!;
    expect(w.s.sale_total).toBe("15600.00"); // 40×312.5 + 10×310
    expect(w.billNet).toBe("7600.00");
    expect(w.previous).toBe("0.00");
    expect(w.newBalance).toBe("7600.00");
    expect(w.words).toBe("پندرہ ہزار چھ سو روپے صرف");
    expect(w.lines).toHaveLength(2);
  });

  it("mandi copy groups by supplier with qty per product; zamindar copy only has mazdoori lines", async () => {
    const m = await mandiCopy(pool(), sup, "2027-03-01", "2027-03-01");
    expect(m).toHaveLength(1);
    expect(m[0]!.byProduct).toEqual([["مالٹا", "50.00"]]);
    const z = await zamindarCopy(pool(), sup, "2027-03-01", "2027-03-01");
    expect(z.rows).toEqual([{ product: "مالٹا", qty: "40.00", amount: "100.00" }]);
    expect(z.words).toBe("ایک سو روپے صرف");
  });

  it("receipt and payment update the party balance at once; statement closing equals the khata balance", async () => {
    const before = await partyBalance(pool(), cust, "customer");
    await expect(createMoneyVoucher(clerk, { kind: "REC", date: "2027-03-02", amount: "1000", party_id: String(cust) })).rejects.toThrow(/Not allowed/);
    const rec = await createMoneyVoucher(acct, { kind: "REC", date: "2027-03-02", amount: "5000", party_id: String(cust) });
    expect(rec.voucher_no).toMatch(/^REC-2027-\d{4}$/);
    expect(d(await partyBalance(pool(), cust, "customer")).minus(before).toFixed(2)).toBe("-5000.00");

    const supBefore = await partyBalance(pool(), sup, "supplier");
    expect(supBefore).toBe("600.00"); // wapsi 50 × 10 + mazdoori 40 × 2.5
    await createMoneyVoucher(acct, { kind: "PAY", date: "2027-03-02", amount: "200", party_id: String(sup) });
    expect(await partyBalance(pool(), sup, "supplier")).toBe("400.00");

    const st = (await statement(pool(), cust, "customer", null, null))!;
    expect(st.closing).toBe(await partyBalance(pool(), cust, "customer"));
    expect(st.rows.map((r) => r.line_no)).toEqual(st.rows.map((_, i) => i + 1));
    // With a date range: opening + movements = closing.
    const ranged = (await statement(pool(), cust, "customer", "2027-03-02", "2027-03-02"))!;
    expect(ranged.opening).toBe("7600.00");
    expect(ranged.closing).toBe("2600.00");
  });

  it("expense goes to its own expense account, never a cash or control account", async () => {
    await expect(createMoneyVoucher(acct, { kind: "EXP", date: "2027-03-02", amount: "300", expense_account_id: String(await accountId("1040")) })).rejects.toThrow(/expense/);
    const v = await createMoneyVoucher(acct, { kind: "EXP", date: "2027-03-02", amount: "300", expense_account_id: String(await accountId("6100")) });
    const lines = await q<{ code: string; debit: string; credit: string }>(
      "SELECT a.code, le.debit, le.credit FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE le.voucher_id = $1 ORDER BY le.id", [v.id]);
    expect(lines).toEqual([{ code: "6100", debit: "300.00", credit: "0.00" }, { code: "1004", debit: "0.00", credit: "300.00" }]);
  });

  it("admin can reverse a receipt; the balance returns", async () => {
    const before = await partyBalance(pool(), cust, "customer");
    const v = await createMoneyVoucher(acct, { kind: "REC", date: "2027-03-03", amount: "700", party_id: String(cust) });
    await expect(reverseVoucher(acct, v.id, "typo")).rejects.toThrow(/Not allowed/);
    await reverseVoucher(admin, v.id, "typo");
    expect(await partyBalance(pool(), cust, "customer")).toBe(before);
    await expect(reverseVoucher(admin, v.id, "again")).rejects.toThrow(/Already reversed/);
  });

  it("share links are signed and expire after 7 days", async () => {
    const tok = await signShare("waybill", { id: String(summaryId) });
    const p = await verifyShare(tok);
    expect(p?.r).toBe("waybill");
    expect(p!.exp - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
    // Tamper a middle character of the signature: the last base64url character carries
    // unused padding bits, so changing it can decode to the same bytes.
    const i = tok.indexOf(".") + 5;
    expect(await verifyShare(tok.slice(0, i) + (tok[i] === "A" ? "B" : "A") + tok.slice(i + 1))).toBeNull();
    const [body, sig] = tok.split(".");
    const forged = Buffer.from(JSON.stringify({ r: "waybill", p: { id: "1" }, exp: Date.now() + 1e9 })).toString("base64url");
    expect(await verifyShare(`${forged}.${sig}`)).toBeNull();
    expect(body).toBeTruthy();
    expect(await verifyShare(await signShare("waybill", { id: "1" }, -1))).toBeNull();
  });

  it("WhatsApp links use the party number in international form", () => {
    expect(whatsappLink("0300-1234567", "hi")).toBe("https://wa.me/923001234567?text=hi");
    expect(whatsappLink("+92 300 1234567", "x")).toBe("https://wa.me/923001234567?text=x");
    expect(whatsappLink(null, "x")).toBeNull();
  });
});
