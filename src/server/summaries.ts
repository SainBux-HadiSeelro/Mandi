/**
 * Summaries (van loads): draft → final (posted) → reversed back to draft.
 * Spec 02 §2.3–2.5, spec 05 §5.2 and §5.5.
 */
import { z } from "zod";
import {
  buildReversal,
  buildSummaryVoucher,
  canFinalize,
  computeSummary,
  formatSummaryNo,
  money,
  type SummaryLineInput,
  type TransferInput,
} from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zDate, zId, zMoney, zRequiredId, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, pool, q, tx, type Db } from "./db-core";
import { AppError } from "./errors";
import { loadVoucher, nextCounter, partyBalance, postVoucher, summaryAccountMap } from "./ledger";

const zQty = () => zMoney();

export const splitSchema = z.object({
  customer_id: zId(),
  qty: zQty(),
  bata_no: zText(10),
});

export const lineSchema = z.object({
  product_id: zRequiredId(),
  supplier_id: zRequiredId(),
  qty: zQty(),
  unit_price: zMoney(),
  return_rate: zMoney(),
  local_freight: zMoney(),
  mazdoori: zMoney(),
  packing: zMoney(),
  incentive: zMoney(),
  splits: z.array(splitSchema).default([]),
});

export const transferSchema = z.object({
  serial: z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().min(1, "ضروری ہے / Required").max(50)),
  from_party_id: zId(),
  qty: zQty(),
  freight: zMoney(),
  return_amount: zMoney(),
});

export const summarySchema = z.object({
  id: zId(),
  date: zDate(),
  with_summary: z.boolean().default(true),
  to_area_id: zRequiredId(),
  customer_id: zRequiredId(),
  from_city: zText(100),
  van_no: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : null), z.string().max(15).nullable()),
  driver_name: zText(100),
  driver_phone: zText(24),
  arrival_date: z.preprocess((v) => (v === "" ? null : v), zDate().nullable().default(null)),
  arrival_time: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().default(null)),
  day_part: z.preprocess((v) => (v === "" ? null : v), z.enum(["subah", "dopahar", "shaam", "raat"]).nullable().default(null)),
  comments: zText(1000),
  driver_freight: zMoney(),
  driver_freight_zero_reason: zText(300),
  driver_payment: zMoney(),
  ontime_incentive: zMoney(),
  incentive_paid: zMoney(),
  incentive_received: zMoney(),
  van_expense: zMoney(),
  other_expense: zMoney(),
  other_income: zMoney(),
  lines: z.array(lineSchema).default([]),
  transfers: z.array(transferSchema).default([]),
});

export type SummaryInput = z.input<typeof summarySchema>;
type Parsed = z.infer<typeof summarySchema>;

function parse(input: unknown): Parsed {
  const r = summarySchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const s = r.data;
  const errs: Record<string, string> = {};
  s.lines.forEach((l, i) => {
    const split = l.splits.reduce((a, x) => a + Number(x.qty), 0);
    if (split > Number(l.qty)) errs[`lines.${i}.splits`] = "بٹا مقدار لائن سے زیادہ ہے / Split qty is more than the line qty";
  });
  if (Object.keys(errs).length) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", errs);
  return s;
}

const lineInputs = (lines: Parsed["lines"]): SummaryLineInput[] =>
  lines.map((l) => ({ ...l, supplier_id: l.supplier_id, product_id: l.product_id }));
const transferInputs = (t: Parsed["transfers"]): TransferInput[] =>
  t.map((x) => ({ party_id: x.from_party_id, freight: x.freight, return: x.return_amount }));

/** Saves a draft (new or existing): header, lines, splits and transfers; totals recomputed on the server. */
export async function saveSummaryDraft(actor: Actor, input: unknown): Promise<{ id: number; summary_no: string }> {
  requirePermission(actor.role, "summary.draft");
  const s = parse(input);
  const totals = computeSummary(s, lineInputs(s.lines), transferInputs(s.transfers));

  return tx(async (c) => {
    const cust = await one<{ is_customer: boolean }>("SELECT is_customer FROM parties WHERE id = $1", [s.customer_id], c);
    if (!cust?.is_customer) throw new AppError("گاہک درست نہیں / Pick a customer", { customer_id: "گاہک چنیں / Pick a customer" });

    const header = {
      date: s.date, with_summary: s.with_summary, to_area_id: s.to_area_id, customer_id: s.customer_id,
      from_city: s.from_city, van_no: s.van_no, driver_name: s.driver_name, driver_phone: s.driver_phone,
      arrival_date: s.arrival_date, arrival_time: s.arrival_time, day_part: s.day_part, comments: s.comments,
      driver_freight: s.driver_freight, driver_freight_zero_reason: s.driver_freight_zero_reason,
      driver_payment: s.driver_payment, ontime_incentive: s.ontime_incentive, incentive_paid: s.incentive_paid,
      incentive_received: s.incentive_received, van_expense: s.van_expense, other_expense: s.other_expense,
      other_income: s.other_income,
      total_qty: money(totals.total_qty), sale_total: money(totals.sale_total), cost_total: money(totals.cost_total),
      customer_net: money(totals.customer_net), profit: money(totals.profit),
    };
    const cols = Object.keys(header);
    const vals = Object.values(header);

    let id: number;
    let summaryNo: string;
    let before: unknown = null;
    if (s.id) {
      const cur = await one<{ status: string; summary_no: string }>("SELECT * FROM summaries WHERE id = $1 FOR UPDATE", [s.id], c);
      if (!cur) throw new AppError("سمری نہیں ملی / Summary not found");
      if (cur.status === "final") throw new AppError("فائنل سمری تبدیل نہیں ہو سکتی۔ پہلے ریورس کریں / A final summary cannot be edited; reverse it first");
      before = { ...cur, lines: await q("SELECT * FROM summary_lines WHERE summary_id = $1 ORDER BY line_no", [s.id], c) };
      await c.query(`UPDATE summaries SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1`, [s.id, ...vals]);
      await c.query("DELETE FROM summary_lines WHERE summary_id = $1", [s.id]);
      await c.query("DELETE FROM transfers WHERE summary_id = $1", [s.id]);
      id = s.id;
      summaryNo = cur.summary_no;
    } else {
      const year = Number(s.date.slice(0, 4));
      summaryNo = formatSummaryNo(year, await nextCounter(c, "SUMMARY", year));
      const r = await one<{ id: number }>(
        `INSERT INTO summaries (summary_no, created_by, ${cols.join(", ")})
         VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")}) RETURNING id`,
        [summaryNo, actor.id, ...vals],
        c,
      );
      id = r!.id;
    }

    for (const [i, l] of s.lines.entries()) {
      const t = totals.lines[i]!;
      const lr = await one<{ id: number }>(
        `INSERT INTO summary_lines (summary_id, line_no, product_id, supplier_id, qty, unit_price, return_rate, local_freight,
           mazdoori, packing, incentive, net_price, line_cost, line_total, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [id, i + 1, l.product_id, l.supplier_id, l.qty, l.unit_price, l.return_rate, l.local_freight, l.mazdoori, l.packing,
          l.incentive, money(t.net_price), money(t.line_cost), money(t.line_total), actor.id],
        c,
      );
      for (const sp of l.splits) {
        if (Number(sp.qty) === 0 && !sp.customer_id) continue;
        await c.query(
          `INSERT INTO summary_line_splits (line_id, customer_id, qty, balance_qty, bata_no, created_by) VALUES ($1,$2,$3,$3,$4,$5)`,
          [lr!.id, sp.customer_id, sp.qty, sp.bata_no, actor.id],
        );
      }
    }
    for (const t of s.transfers) {
      await c.query(
        `INSERT INTO transfers (summary_id, from_party_id, serial, qty, freight, return_amount, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, t.from_party_id, t.serial, t.qty, t.freight, t.return_amount, actor.id],
      );
    }
    await audit(c, actor.id, s.id ? "update" : "create", "summaries", id, before, { ...header, summary_no: summaryNo, lines: s.lines, transfers: s.transfers });
    return { id, summary_no: summaryNo };
  });
}

interface LoadedSummary {
  header: Record<string, unknown> & {
    id: number; summary_no: string; date: string; status: string; customer_id: number; to_area_id: number;
    voucher_id: number | null; driver_freight: string; driver_freight_zero_reason: string | null;
  };
  lines: (Record<string, unknown> & { id: number; product_id: number; supplier_id: number; qty: string; unit_price: string;
    return_rate: string; local_freight: string; mazdoori: string; packing: string; incentive: string;
    splits: { customer_id: number | null; qty: string; bata_no: string | null }[] })[];
  transfers: { serial: string; from_party_id: number | null; qty: string; freight: string; return_amount: string }[];
}

export async function loadSummary(db: Db, id: number, lock = false): Promise<LoadedSummary | null> {
  const header = await one<LoadedSummary["header"]>(`SELECT * FROM summaries WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id], db);
  if (!header) return null;
  const lines = await q<LoadedSummary["lines"][number]>(
    `SELECT l.*, p.name_ur AS product_name, s.name AS supplier_name FROM summary_lines l
     JOIN products p ON p.id = l.product_id JOIN parties s ON s.id = l.supplier_id
     WHERE l.summary_id = $1 ORDER BY l.line_no, l.id`,
    [id],
    db,
  );
  const splits = await q<{ line_id: number; customer_id: number | null; qty: string; bata_no: string | null }>(
    `SELECT sp.line_id, sp.customer_id, sp.qty, sp.bata_no FROM summary_line_splits sp
     JOIN summary_lines l ON l.id = sp.line_id WHERE l.summary_id = $1 ORDER BY sp.id`,
    [id],
    db,
  );
  for (const l of lines) l.splits = splits.filter((s) => s.line_id === l.id).map(({ line_id: _l, ...s }) => s);
  const transfers = await q<LoadedSummary["transfers"][number]>(
    "SELECT serial, from_party_id, qty, freight, return_amount FROM transfers WHERE summary_id = $1 ORDER BY id",
    [id],
    db,
  );
  return { header, lines, transfers };
}

export async function getSummary(actor: Actor, id: number) {
  requirePermission(actor.role, "summary.view");
  return loadSummary(pool(), id);
}

async function settingsLock(db: Db): Promise<string | null> {
  return (await one<{ locked_until: string | null }>("SELECT locked_until FROM settings WHERE id = 1", [], db))?.locked_until ?? null;
}

async function finalizeIn(c: Db, actor: Actor, id: number): Promise<{ voucher_no: string; profit: string }> {
  const s = await loadSummary(c, id, true);
  if (!s) throw new AppError("سمری نہیں ملی / Summary not found");
  const h = s.header;
  if (h.status === "final") throw new AppError(`سمری ${h.summary_no} پہلے سے فائنل ہے / Summary ${h.summary_no} is already final`);
  const lines: SummaryLineInput[] = s.lines;
  const transfers: TransferInput[] = s.transfers.map((t) => ({ party_id: t.from_party_id, freight: t.freight, return: t.return_amount }));
  const check = canFinalize(h as unknown as Parameters<typeof canFinalize>[0], lines);
  if (!check.ok) throw new AppError(`${h.summary_no}: ${check.errors.join("; ")}`);
  const lock = await settingsLock(c);
  if (lock && h.date <= lock) throw new AppError(`تاریخ ${lock} تک بند ہے / Period is locked up to ${lock}`);

  const totals = computeSummary(h as never, lines, transfers);
  const accounts = await summaryAccountMap(c);
  const draft = buildSummaryVoucher(
    { summary_no: h.summary_no, date: h.date, customer_id: h.customer_id, header: h as never, lines, transfers },
    accounts,
  );
  // A summary posted again after a reversal gets -2, -3 ... so voucher numbers stay unique.
  const prior = await one<{ n: number }>("SELECT count(*)::int AS n FROM vouchers WHERE source_summary_id = $1 AND reverses_id IS NULL", [id], c);
  const voucherNo = `SUM-${h.summary_no}${prior!.n > 0 ? `-${prior!.n + 1}` : ""}`;
  const prevBal = await partyBalance(c, h.customer_id, "customer", h.date);
  const v = await postVoucher(c, draft, { voucherNo, sourceSummaryId: id, userId: actor.id });
  await c.query(
    `UPDATE summaries SET status = 'final', voucher_id = $2, total_qty = $3, sale_total = $4, cost_total = $5,
       customer_net = $6, profit = $7, previous_balance = $8 WHERE id = $1`,
    [id, v.id, money(totals.total_qty), money(totals.sale_total), money(totals.cost_total), money(totals.customer_net), money(totals.profit), prevBal],
  );
  await audit(c, actor.id, "finalize", "summaries", id, { status: h.status }, { status: "final", voucher_no: v.voucher_no, profit: money(totals.profit) });
  return { voucher_no: v.voucher_no, profit: money(totals.profit) };
}

/** Recompute, check, post one balanced SUM voucher and lock the summary, all in one transaction. */
export async function finalizeSummary(actor: Actor, id: number) {
  requirePermission(actor.role, "summary.finalize");
  return tx((c) => finalizeIn(c, actor, id));
}

/** Finalize every draft of a date; each summary gets its own voucher and its own transaction. */
export async function finalizeSummariesForDate(actor: Actor, date: string) {
  requirePermission(actor.role, "summary.finalize");
  const drafts = await q<{ id: number; summary_no: string }>(
    "SELECT id, summary_no FROM summaries WHERE date = $1 AND status <> 'final' ORDER BY id",
    [date],
  );
  const out: { id: number; summary_no: string; ok: boolean; error?: string; voucher_no?: string }[] = [];
  for (const d of drafts) {
    try {
      const r = await tx((c) => finalizeIn(c, actor, d.id));
      out.push({ ...d, ok: true, voucher_no: r.voucher_no });
    } catch (e) {
      out.push({ ...d, ok: false, error: (e as Error).message });
    }
  }
  return out;
}

/** Admin: mirror voucher (debit and credit swapped, linked by reverses_id), summary back to draft. */
export async function reverseSummary(actor: Actor, id: number, reason: string) {
  requirePermission(actor.role, "reverse");
  if (!reason?.trim()) throw new AppError("وجہ لکھیں / Give a reason", { reason: "ضروری ہے / Required" });
  return tx(async (c) => {
    const h = await one<{ status: string; voucher_id: number | null; summary_no: string }>(
      "SELECT status, voucher_id, summary_no FROM summaries WHERE id = $1 FOR UPDATE",
      [id],
      c,
    );
    if (!h) throw new AppError("سمری نہیں ملی / Summary not found");
    if (h.status !== "final" || !h.voucher_id) throw new AppError("صرف فائنل سمری ریورس ہو سکتی ہے / Only a final summary can be reversed");
    const orig = await loadVoucher(c, h.voucher_id);
    const rev = buildReversal(orig, orig.date);
    rev.narration = `Reversal of ${orig.voucher_no}: ${reason.trim()}`;
    const n = await one<{ n: number }>("SELECT count(*)::int AS n FROM vouchers WHERE reverses_id = $1", [orig.id], c);
    if (n!.n > 0) throw new AppError("یہ واؤچر پہلے ہی ریورس ہو چکا ہے / This voucher is already reversed");
    const v = await postVoucher(c, rev, { voucherNo: `${orig.voucher_no}-R`, reversesId: orig.id, sourceSummaryId: id, userId: actor.id });
    await c.query("UPDATE summaries SET status = 'draft', voucher_id = NULL WHERE id = $1", [id]);
    await audit(c, actor.id, "reverse", "summaries", id, { status: "final", voucher_id: h.voucher_id }, { status: "draft", reversal_voucher: v.voucher_no, reason });
    return { voucher_no: v.voucher_no };
  });
}

/** Deletes a draft that was never posted. */
export async function deleteSummaryDraft(actor: Actor, id: number) {
  requirePermission(actor.role, "summary.draft");
  await tx(async (c) => {
    const before = await one<{ status: string }>("SELECT * FROM summaries WHERE id = $1 FOR UPDATE", [id], c);
    if (!before) throw new AppError("سمری نہیں ملی / Summary not found");
    const posted = await one("SELECT 1 FROM vouchers WHERE source_summary_id = $1 LIMIT 1", [id], c);
    if (before.status === "final" || posted) throw new AppError("پوسٹ شدہ سمری حذف نہیں ہو سکتی / A summary that was ever posted cannot be deleted");
    await c.query("DELETE FROM summaries WHERE id = $1", [id]);
    await audit(c, actor.id, "delete", "summaries", id, before, null);
  });
}
