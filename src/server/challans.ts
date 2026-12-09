/**
 * Challans: one van trip that carries many summaries (spec 04 §4.4, 05 §5.2).
 * A draft can be edited; finalize posts one CHN voucher for the driver
 * payment, van mazdoori and other expense (less what the driver handed back).
 * Admin can reverse a final challan, which puts it back to draft.
 */
import { z } from "zod";
import { buildReversal, d, money, type VoucherDraft } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zDate, zId, zMoney, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, pool, q, tx, type Db } from "./db-core";
import { AppError } from "./errors";
import { accountIdByCode, loadVoucher, nextCounter, postVoucher } from "./ledger";

export const challanSchema = z.object({
  id: zId(),
  date: zDate(),
  van_no: zText(50),
  driver_phone: zText(24),
  remarks: zText(1000),
  driver_payment: zMoney(),
  driver_received: zMoney(),
  other_expense: zMoney(),
  van_mazdoori: zMoney(),
  summary_ids: z.array(z.coerce.number().int().positive()).default([]),
});
export type ChallanInput = z.input<typeof challanSchema>;

export interface ChallanHeader {
  id: number; challan_no: string; date: string; van_no: string | null; driver_phone: string | null; remarks: string | null;
  driver_payment: string; driver_received: string; other_expense: string; van_mazdoori: string; status: string; voucher_id: number | null;
}
export interface ChallanSummaryRow {
  id: number; summary_no: string; date: string; customer: string; area: string; van_no: string | null;
  total_qty: string; driver_freight: string; profit: string; status: string;
}

/** Challan profit = Σ summary profit + driver received − (van mazdoori + driver payment + other expense). */
export function challanTotals(h: Pick<ChallanHeader, "driver_payment" | "driver_received" | "other_expense" | "van_mazdoori">, rows: Pick<ChallanSummaryRow, "total_qty" | "driver_freight" | "profit">[]) {
  const qty = rows.reduce((s, r) => s.plus(r.total_qty), d(0));
  const freight = rows.reduce((s, r) => s.plus(r.driver_freight), d(0));
  const summaryProfit = rows.reduce((s, r) => s.plus(r.profit), d(0));
  const profit = summaryProfit.plus(h.driver_received).minus(h.van_mazdoori).minus(h.driver_payment).minus(h.other_expense);
  return { count: rows.length, qty: money(qty), freight: money(freight), summaryProfit: money(summaryProfit), profit: money(profit) };
}

/**
 * CHN voucher (spec 2.6): Dr 4030 driver payment, Dr 10000 van mazdoori,
 * Dr 10080 other expense, Cr cash. Money the driver handed back is Dr cash, Cr 4030.
 */
export function buildChallanVoucher(
  h: Pick<ChallanHeader, "challan_no" | "date" | "driver_payment" | "driver_received" | "other_expense" | "van_mazdoori">,
  a: { cash: number; driverFreight: number; mazdoori: number; otherExpense: number },
): VoucherDraft {
  const lines: VoucherDraft["lines"] = [];
  const dr = (account_id: number, amt: string, memo: string) => { if (d(amt).gt(0)) lines.push({ account_id, debit: d(amt), credit: d(0), memo }); };
  const cr = (account_id: number, amt: string, memo: string) => { if (d(amt).gt(0)) lines.push({ account_id, debit: d(0), credit: d(amt), memo }); };
  dr(a.driverFreight, h.driver_payment, "ڈرائیور کو ادائیگی / Driver payment");
  dr(a.mazdoori, h.van_mazdoori, "گاڑی مزدوری / Van mazdoori");
  dr(a.otherExpense, h.other_expense, "دیگر خرچہ / Other expense");
  cr(a.driverFreight, h.driver_received, "ڈرائیور سے وصولی / Received from driver");
  const net = d(h.driver_payment).plus(h.van_mazdoori).plus(h.other_expense).minus(h.driver_received);
  if (net.gt(0)) cr(a.cash, money(net), "نقد / Cash");
  else if (net.lt(0)) dr(a.cash, money(net.negated()), "نقد / Cash");
  return { type: "CHN", date: h.date, narration: `Challan ${h.challan_no}`, lines };
}

export async function loadChallan(db: Db, id: number, lock = false) {
  const header = await one<ChallanHeader>(`SELECT * FROM challans WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id], db);
  if (!header) return null;
  const summaries = await q<ChallanSummaryRow>(
    `SELECT s.id, s.summary_no, s.date, c.name AS customer, a.name AS area, s.van_no, s.total_qty, s.driver_freight, s.profit, s.status
     FROM challan_summaries cs JOIN summaries s ON s.id = cs.summary_id
     JOIN parties c ON c.id = s.customer_id JOIN areas a ON a.id = s.to_area_id
     WHERE cs.challan_id = $1 ORDER BY s.summary_no`, [id], db);
  const voucher = header.voucher_id ? await one<{ voucher_no: string }>("SELECT voucher_no FROM vouchers WHERE id = $1", [header.voucher_id], db) : null;
  return { header, summaries, totals: challanTotals(header, summaries), voucher_no: voucher?.voucher_no ?? null };
}

/** Summaries of a date (and van, when given) that are not in another challan. */
export async function candidateSummaries(db: Db, date: string, van: string | null, challanId: number | null) {
  return q<ChallanSummaryRow>(
    `SELECT s.id, s.summary_no, s.date, c.name AS customer, a.name AS area, s.van_no, s.total_qty, s.driver_freight, s.profit, s.status
     FROM summaries s JOIN parties c ON c.id = s.customer_id JOIN areas a ON a.id = s.to_area_id
     LEFT JOIN challan_summaries cs ON cs.summary_id = s.id
     WHERE s.date = $1 AND ($2::text IS NULL OR s.van_no ILIKE $2) AND (cs.challan_id IS NULL OR cs.challan_id = $3)
     ORDER BY s.summary_no`, [date, van ? `%${van}%` : null, challanId ?? 0], db);
}

export async function saveChallanDraft(actor: Actor, input: unknown): Promise<{ id: number; challan_no: string }> {
  requirePermission(actor.role, "summary.draft");
  const r = challanSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const i = r.data;
  const ids = [...new Set(i.summary_ids)];
  return tx(async (c) => {
    let id: number;
    let challanNo: string;
    let before: ChallanHeader | null = null;
    const fields = [i.date, i.van_no?.toUpperCase() ?? null, i.driver_phone, i.remarks, i.driver_payment, i.driver_received, i.other_expense, i.van_mazdoori];
    if (i.id) {
      before = await one<ChallanHeader>("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [i.id], c) ?? null;
      if (!before) throw new AppError("چالان نہیں ملا / Challan not found");
      if (before.status === "final") throw new AppError(`چالان ${before.challan_no} فائنل ہے، پہلے ریورس کریں / Challan is final; reverse it first`);
      await c.query(
        `UPDATE challans SET date = $2, van_no = $3, driver_phone = $4, remarks = $5, driver_payment = $6, driver_received = $7,
           other_expense = $8, van_mazdoori = $9 WHERE id = $1`, [i.id, ...fields]);
      id = i.id;
      challanNo = before.challan_no;
    } else {
      const year = Number(i.date.slice(0, 4));
      challanNo = `CH-${year}-${String(await nextCounter(c, "CH", year)).padStart(4, "0")}`;
      const row = await one<{ id: number }>(
        `INSERT INTO challans (challan_no, date, van_no, driver_phone, remarks, driver_payment, driver_received, other_expense, van_mazdoori, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [challanNo, ...fields, actor.id], c);
      id = row!.id;
    }
    // Every summary must be of the challan's date and not in another challan.
    if (ids.length) {
      const bad = await q<{ summary_no: string; date: string; other: string | null }>(
        `SELECT s.summary_no, s.date, oc.challan_no AS other FROM summaries s
         LEFT JOIN challan_summaries cs ON cs.summary_id = s.id AND cs.challan_id <> $2
         LEFT JOIN challans oc ON oc.id = cs.challan_id
         WHERE s.id = ANY($1) AND (s.date <> $3 OR cs.challan_id IS NOT NULL)`, [ids, id, i.date], c);
      if (bad.length) {
        throw new AppError(bad.map((b) => b.other
          ? `${b.summary_no} پہلے سے چالان ${b.other} میں ہے / already in challan ${b.other}`
          : `${b.summary_no} کی تاریخ ${b.date} ہے / is dated ${b.date}`).join("; "), { summary_ids: "Check summaries" });
      }
      const found = await one<{ n: number }>("SELECT count(*)::int AS n FROM summaries WHERE id = ANY($1)", [ids], c);
      if (found!.n !== ids.length) throw new AppError("کچھ سمریاں نہیں ملیں / Some summaries were not found");
    }
    await c.query("UPDATE summaries SET challan_id = NULL WHERE challan_id = $1 AND NOT (id = ANY($2))", [id, ids]);
    await c.query("DELETE FROM challan_summaries WHERE challan_id = $1 AND NOT (summary_id = ANY($2))", [id, ids]);
    for (const sid of ids) {
      await c.query("INSERT INTO challan_summaries (challan_id, summary_id, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, sid, actor.id]);
    }
    if (ids.length) await c.query("UPDATE summaries SET challan_id = $1 WHERE id = ANY($2) AND challan_id IS DISTINCT FROM $1", [id, ids]);
    await audit(c, actor.id, i.id ? "update" : "create", "challans", id, before, { ...i, summary_ids: ids, challan_no: challanNo });
    return { id, challan_no: challanNo };
  });
}

export async function finalizeChallan(actor: Actor, id: number): Promise<{ voucher_no: string | null }> {
  requirePermission(actor.role, "summary.finalize");
  return tx(async (c) => {
    const ch = await loadChallan(c, id, true);
    if (!ch) throw new AppError("چالان نہیں ملا / Challan not found");
    const h = ch.header;
    if (h.status === "final") throw new AppError(`چالان ${h.challan_no} پہلے سے فائنل ہے / Challan is already final`);
    if (ch.summaries.length === 0) throw new AppError("چالان میں کم از کم ایک سمری ہو / Add at least one summary");
    const drafts = ch.summaries.filter((s) => s.status !== "final");
    if (drafts.length) throw new AppError(`پہلے یہ سمریاں فائنل کریں / Finalize these summaries first: ${drafts.map((s) => s.summary_no).join(", ")}`);
    const draft = buildChallanVoucher(h, {
      cash: await accountIdByCode(c, "1004"), driverFreight: await accountIdByCode(c, "4030"),
      mazdoori: await accountIdByCode(c, "10000"), otherExpense: await accountIdByCode(c, "10080"),
    });
    let voucherId: number | null = null;
    let voucherNo: string | null = null;
    if (draft.lines.length) {
      const prior = await one<{ n: number }>("SELECT count(*)::int AS n FROM vouchers WHERE source_challan_id = $1 AND reverses_id IS NULL", [id], c);
      const v = await postVoucher(c, draft, { voucherNo: `CHN-${h.challan_no}${prior!.n > 0 ? `-${prior!.n + 1}` : ""}`, sourceChallanId: id, userId: actor.id });
      voucherId = v.id;
      voucherNo = v.voucher_no;
    }
    await c.query("UPDATE challans SET status = 'final', voucher_id = $2 WHERE id = $1", [id, voucherId]);
    await audit(c, actor.id, "finalize", "challans", id, { status: h.status }, { status: "final", voucher_no: voucherNo, profit: ch.totals.profit });
    return { voucher_no: voucherNo };
  });
}

export async function reverseChallan(actor: Actor, id: number, reason: string) {
  requirePermission(actor.role, "reverse");
  if (!reason?.trim()) throw new AppError("وجہ لکھیں / Give a reason", { reason: "Required" });
  return tx(async (c) => {
    const h = await one<ChallanHeader>("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [id], c);
    if (!h) throw new AppError("چالان نہیں ملا / Challan not found");
    if (h.status !== "final") throw new AppError("صرف فائنل چالان ریورس ہو سکتا ہے / Only a final challan can be reversed");
    let reversal: string | null = null;
    if (h.voucher_id) {
      const orig = await loadVoucher(c, h.voucher_id);
      const rev = buildReversal(orig, orig.date);
      rev.narration = `Reversal of ${orig.voucher_no}: ${reason.trim()}`;
      reversal = (await postVoucher(c, rev, { voucherNo: `${orig.voucher_no}-R`, reversesId: orig.id, sourceChallanId: id, userId: actor.id })).voucher_no;
    }
    await c.query("UPDATE challans SET status = 'draft', voucher_id = NULL WHERE id = $1", [id]);
    await audit(c, actor.id, "reverse", "challans", id, { status: "final", voucher_id: h.voucher_id }, { status: "draft", reversal_voucher: reversal, reason });
    return { voucher_no: reversal };
  });
}

export async function deleteChallanDraft(actor: Actor, id: number) {
  requirePermission(actor.role, "summary.draft");
  await tx(async (c) => {
    const before = await one<ChallanHeader>("SELECT * FROM challans WHERE id = $1 FOR UPDATE", [id], c);
    if (!before) throw new AppError("چالان نہیں ملا / Challan not found");
    const posted = await one("SELECT 1 FROM vouchers WHERE source_challan_id = $1 LIMIT 1", [id], c);
    if (before.status === "final" || posted) throw new AppError("پوسٹ شدہ چالان حذف نہیں ہو سکتا / A challan that was ever posted cannot be deleted");
    await c.query("UPDATE summaries SET challan_id = NULL WHERE challan_id = $1", [id]);
    await c.query("DELETE FROM challan_summaries WHERE challan_id = $1", [id]);
    await c.query("DELETE FROM challans WHERE id = $1", [id]);
    await audit(c, actor.id, "delete", "challans", id, before, null);
  });
}

export async function getChallan(actor: Actor, id: number) {
  requirePermission(actor.role, "summary.view");
  return loadChallan(pool(), id);
}
