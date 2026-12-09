/**
 * Review screens after the migration (spec 04 §4.10):
 *  1. Old cash-book rows on 6450: move each to the right account with a JV.
 *  2. Near-duplicate parties, areas and products: merge one into the other.
 *  3. Summaries whose recomputed profit differs from the old PLoss: mark as checked.
 * Posted rows are never edited; moves and merges are new vouchers.
 */
import { z } from "zod";
import { businessToday, d, type VoucherDraft } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zId, zRequiredId, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, q, tx, type Db } from "./db-core";
import { AppError } from "./errors";
import { accountIdByCode, postVoucher } from "./ledger";

export const LEGACY_SHOP_CODE = "6450";
/** The JV lines that move a row off 6450 are not rows to review themselves. */
const NOT_A_MOVE = "NOT EXISTS (SELECT 1 FROM review_reassignments m WHERE m.voucher_id = v.id)";

/* ---------------------------------------------------------------- 1. 6450 */

export interface Row6450 { entry_id: number; date: string; voucher_no: string; debit: string; credit: string; description: string | null; other: string | null; moved_to: string | null }

export async function list6450(db: Db, f: { from?: string | null; to?: string | null; text?: string | null; open?: boolean; limit?: number; offset?: number }) {
  const where = `a.code = '${LEGACY_SHOP_CODE}' AND v.reverses_id IS NULL AND ${NOT_A_MOVE} AND ($1::date IS NULL OR le.date >= $1) AND ($2::date IS NULL OR le.date <= $2)
     AND ($3::text IS NULL OR le.description ILIKE '%' || $3 || '%' OR v.narration ILIKE '%' || $3 || '%')
     AND (NOT $4 OR rr.entry_id IS NULL)`;
  const p = [f.from ?? null, f.to ?? null, f.text ?? null, f.open ?? true];
  const rows = await q<Row6450>(
    `SELECT le.id AS entry_id, le.date::text AS date, v.voucher_no, le.debit, le.credit, COALESCE(le.description, v.narration) AS description,
            (SELECT string_agg(DISTINCT a2.code || ' ' || a2.name || COALESCE(' · ' || p2.name, ''), '، ')
               FROM ledger_entries l2 JOIN accounts a2 ON a2.id = l2.account_id LEFT JOIN parties p2 ON p2.id = l2.party_id
              WHERE l2.voucher_id = le.voucher_id AND l2.id <> le.id) AS other,
            ta.code || ' ' || ta.name || COALESCE(' · ' || tp.name, '') AS moved_to
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
     LEFT JOIN review_reassignments rr ON rr.entry_id = le.id AND NOT EXISTS (SELECT 1 FROM vouchers rv WHERE rv.reverses_id = rr.voucher_id) LEFT JOIN accounts ta ON ta.id = rr.account_id LEFT JOIN parties tp ON tp.id = rr.party_id
     WHERE ${where} ORDER BY le.date, le.id LIMIT $5 OFFSET $6`, [...p, f.limit ?? 100, f.offset ?? 0], db);
  const tot = await one<{ n: number; debit: string; credit: string }>(
    `SELECT count(*)::int AS n, COALESCE(sum(le.debit),0)::text AS debit, COALESCE(sum(le.credit),0)::text AS credit
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
     LEFT JOIN review_reassignments rr ON rr.entry_id = le.id AND NOT EXISTS (SELECT 1 FROM vouchers rv WHERE rv.reverses_id = rr.voucher_id) WHERE ${where}`, p, db);
  return { rows, total: tot! };
}

export const reassignSchema = z.object({
  entry_ids: z.array(z.coerce.number().int().positive()).min(1, "کم از کم ایک لائن چنیں / Pick at least one row"),
  account_id: zRequiredId(),
  party_id: zId(),
  narration: zText(300),
});

/**
 * Moves the chosen 6450 rows to an account (and party, for AR/AP): one JV per
 * date, each row mirrored off 6450 onto the target. A row moves only once.
 */
export async function reassign6450(actor: Actor, input: unknown): Promise<{ vouchers: string[]; moved: number }> {
  requirePermission(actor.role, "vouchers.write");
  const r = reassignSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const i = r.data;
  return tx(async (c) => {
    const legacy = await accountIdByCode(c, LEGACY_SHOP_CODE);
    const target = await one<{ id: number; code: string; is_control: boolean; active: boolean }>("SELECT id, code, is_control, active FROM accounts WHERE id = $1", [i.account_id], c);
    if (!target || !target.active || target.id === legacy) throw new AppError("درست کھاتہ چنیں / Pick a valid account", { account_id: "Account" });
    if (target.is_control && !i.party_id) throw new AppError("اس کھاتے کے لیے پارٹی چنیں / Pick the party for this account", { party_id: "Required" });
    const party = target.is_control ? i.party_id : null;
    // A move whose JV was reversed no longer counts.
    await c.query("DELETE FROM review_reassignments WHERE entry_id = ANY($1) AND voucher_id IN (SELECT reverses_id FROM vouchers WHERE reverses_id IS NOT NULL)", [i.entry_ids]);
    const rows = await q<{ id: number; date: string; debit: string; credit: string; account_id: number; done: number | null }>(
      `SELECT le.id, le.date::text AS date, le.debit, le.credit, le.account_id, rr.entry_id AS done
       FROM ledger_entries le LEFT JOIN review_reassignments rr ON rr.entry_id = le.id AND NOT EXISTS (SELECT 1 FROM vouchers rv WHERE rv.reverses_id = rr.voucher_id) WHERE le.id = ANY($1) FOR UPDATE OF le`, [i.entry_ids], c);
    if (rows.length !== new Set(i.entry_ids).size) throw new AppError("کچھ لائنیں نہیں ملیں / Some rows were not found");
    if (rows.some((x) => x.account_id !== legacy)) throw new AppError(`صرف ${LEGACY_SHOP_CODE} کی لائنیں / Only ${LEGACY_SHOP_CODE} rows can be moved here`);
    if (rows.some((x) => x.done)) throw new AppError("کچھ لائنیں پہلے ہی منتقل ہو چکی ہیں / Some rows were already moved");
    const byDate = new Map<string, typeof rows>();
    for (const x of rows) byDate.set(x.date, [...(byDate.get(x.date) ?? []), x]);
    const vouchers: string[] = [];
    for (const [date, rs] of [...byDate.entries()].sort()) {
      const lines: VoucherDraft["lines"] = [];
      for (const x of rs) {
        const net = d(x.debit).minus(x.credit); // what 6450 holds from this row
        if (net.isZero()) continue;
        const amt = net.abs();
        const memo = `6450 → ${target.code} (row ${x.id})`;
        lines.push({ account_id: target.id, party_id: party, debit: net.gt(0) ? amt : d(0), credit: net.gt(0) ? d(0) : amt, memo });
        lines.push({ account_id: legacy, debit: net.gt(0) ? d(0) : amt, credit: net.gt(0) ? amt : d(0), memo });
      }
      if (!lines.length) continue;
      const v = await postVoucher(c, { type: "JV", date, narration: i.narration ?? `پرانا 6450 درست کھاتے میں / Old 6450 moved to ${target.code}`, lines }, { userId: actor.id });
      for (const x of rs) {
        await c.query("INSERT INTO review_reassignments (entry_id, voucher_id, account_id, party_id, created_by) VALUES ($1,$2,$3,$4,$5)", [x.id, v.id, target.id, party, actor.id]);
      }
      vouchers.push(v.voucher_no);
    }
    await audit(c, actor.id, "create", "review_reassignments", null, null, { entry_ids: i.entry_ids, account_id: target.id, party_id: party, vouchers });
    return { vouchers, moved: rows.length };
  });
}

/* ---------------------------------------------------------------- 2. near-duplicates */

export type MergeKind = "party" | "area" | "product";
const TABLE: Record<MergeKind, { table: string; name: string }> = {
  party: { table: "parties", name: "name" },
  area: { table: "areas", name: "name" },
  product: { table: "products", name: "name_ur" },
};

/** Squeezes a name for comparison: no spaces, dots, dashes or common suffixes. */
export const SQUEEZE_SQL = (col: string) =>
  `regexp_replace(regexp_replace(${col}, '(اینڈ\\s*(کو|کمپنی|سنز|برادرز)|&\\s*(co|sons))', '', 'gi'), '[\\s\\.\\-_،,()]+', '', 'g')`;

export interface DupPair { a_id: number; a_name: string; a_info: string; a_count: number; b_id: number; b_name: string; b_info: string; b_count: number; score: number }

/** Pairs of active records whose squeezed names are near-identical (trigram similarity), best first. */
export async function nearDuplicates(db: Db, kind: MergeKind, minScore = 0.55, limit = 200): Promise<DupPair[]> {
  const t = TABLE[kind];
  const info = kind === "party"
    ? `CASE WHEN x.is_customer THEN 'گاہک' ELSE '' END || CASE WHEN x.is_supplier THEN ' سپلائر' ELSE '' END || COALESCE(' · ' || ar.name, '')
       || ' · ' || (SELECT count(*) FROM ledger_entries le WHERE le.party_id = x.id) || ' اندراج'`
    : kind === "area"
      ? `COALESCE(x.code, '') || ' · ' || (SELECT count(*) FROM summaries s WHERE s.to_area_id = x.id) || ' سمریاں'`
      : `COALESCE(x.code, '') || ' · ' || (SELECT count(*) FROM summary_lines l WHERE l.product_id = x.id) || ' لائنیں'`;
  const join = kind === "party" ? "LEFT JOIN areas ar ON ar.id = x.area_id" : "";
  // How much uses each record, so the screen can suggest keeping the busier one.
  const uses = kind === "party" ? "(SELECT count(*) FROM ledger_entries le WHERE le.party_id = $ID)"
    : kind === "area" ? "(SELECT count(*) FROM summaries s WHERE s.to_area_id = $ID)" : "(SELECT count(*) FROM summary_lines l WHERE l.product_id = $ID)";
  return q<DupPair>(
    `WITH n AS MATERIALIZED (
       SELECT x.id, x.${t.name} AS name, ${SQUEEZE_SQL(`x.${t.name}`)} AS sq
       FROM ${t.table} x WHERE x.active AND x.merged_into_id IS NULL
     ),
     m AS MATERIALIZED (SELECT * FROM n WHERE length(sq) >= 3),
     pairs AS MATERIALIZED (
       SELECT a.id AS a_id, a.name AS a_name, b.id AS b_id, b.name AS b_name, similarity(a.sq, b.sq) AS sim, a.sq AS asq, b.sq AS bsq
       FROM m a JOIN m b ON a.id < b.id AND a.sq % b.sq
     )
     SELECT p.a_id, p.a_name, (SELECT ${info} FROM ${t.table} x ${join} WHERE x.id = p.a_id) AS a_info, ${uses.replace("$ID", "p.a_id")}::int AS a_count,
            p.b_id, p.b_name, (SELECT ${info} FROM ${t.table} x ${join} WHERE x.id = p.b_id) AS b_info, ${uses.replace("$ID", "p.b_id")}::int AS b_count,
            round(p.sim::numeric, 2)::float AS score
     FROM pairs p
     WHERE p.sim >= $1
       -- "علاقہ 1" and "علاقہ 11" differ only in their number: not duplicates
       AND regexp_replace(p.asq, '[^0-9]', '', 'g') = regexp_replace(p.bsq, '[^0-9]', '', 'g')
     ORDER BY score DESC, p.a_name LIMIT $2`, [minScore, limit], db);
}

export const mergeSchema = z.object({ kind: z.enum(["party", "area", "product"]), from_id: zRequiredId(), into_id: zRequiredId() });

/**
 * Admin: merge one record into another. Posted rows keep pointing at the old
 * record (the ledger is never edited); a party's AR/AP balance moves to the
 * kept party with one JV. Drafts, rates, bardana and masters are repointed.
 * The old record becomes inactive with merged_into_id set.
 */
export async function mergeRecords(actor: Actor, input: unknown): Promise<{ voucher_no: string | null }> {
  requirePermission(actor.role, "admin");
  const r = mergeSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const { kind, from_id, into_id } = r.data;
  if (from_id === into_id) throw new AppError("ایک ہی ریکارڈ / Same record");
  const t = TABLE[kind];
  return tx(async (c) => {
    const rows = await q<{ id: number; name: string; active: boolean; merged_into_id: number | null }>(
      `SELECT id, ${t.name} AS name, active, merged_into_id FROM ${t.table} WHERE id = ANY($1) FOR UPDATE`, [[from_id, into_id]], c);
    const from = rows.find((x) => x.id === from_id), into = rows.find((x) => x.id === into_id);
    if (!from || !into) throw new AppError("ریکارڈ نہیں ملا / Record not found");
    if (from.merged_into_id || into.merged_into_id) throw new AppError("یہ پہلے ہی ضم ہو چکا ہے / Already merged");
    let voucherNo: string | null = null;
    let voucherId: number | null = null;
    const draftSummaries = "(SELECT id FROM summaries WHERE status <> 'final')";

    if (kind === "party") {
      const bal = await q<{ account_id: number; b: string }>(
        `SELECT le.account_id, sum(le.debit - le.credit)::text AS b FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
         WHERE le.party_id = $1 AND a.is_control GROUP BY le.account_id HAVING sum(le.debit - le.credit) <> 0`, [from_id], c);
      if (bal.length) {
        const lines: VoucherDraft["lines"] = [];
        const memo = `ضم: ${from.name} → ${into.name}`;
        for (const x of bal) {
          const b = d(x.b);
          lines.push({ account_id: x.account_id, party_id: from_id, debit: b.lt(0) ? b.abs() : d(0), credit: b.gt(0) ? b : d(0), memo });
          lines.push({ account_id: x.account_id, party_id: into_id, debit: b.gt(0) ? b : d(0), credit: b.lt(0) ? b.abs() : d(0), memo });
        }
        const v = await postVoucher(c, { type: "JV", date: businessToday(), narration: `پارٹی ضم / Party merge: ${from.name} → ${into.name}`, lines }, { userId: actor.id });
        voucherNo = v.voucher_no;
        voucherId = v.id;
      }
      await c.query(
        `UPDATE parties i SET is_customer = i.is_customer OR f.is_customer, is_supplier = i.is_supplier OR f.is_supplier,
           mobile = COALESCE(i.mobile, f.mobile), phone = COALESCE(i.phone, f.phone), whatsapp = COALESCE(i.whatsapp, f.whatsapp),
           area_id = COALESCE(i.area_id, f.area_id), address = COALESCE(i.address, f.address)
         FROM parties f WHERE i.id = $1 AND f.id = $2`, [into_id, from_id]);
      await c.query(`UPDATE summaries SET customer_id = $1 WHERE customer_id = $2 AND id IN ${draftSummaries}`, [into_id, from_id]);
      await c.query(`UPDATE summary_lines SET supplier_id = $1 WHERE supplier_id = $2 AND summary_id IN ${draftSummaries}`, [into_id, from_id]);
      await c.query(`UPDATE summary_line_splits SET customer_id = $1 WHERE customer_id = $2 AND line_id IN (SELECT id FROM summary_lines WHERE summary_id IN ${draftSummaries})`, [into_id, from_id]);
      await c.query(`UPDATE transfers SET from_party_id = $1 WHERE from_party_id = $2 AND summary_id IN ${draftSummaries}`, [into_id, from_id]);
      await c.query(
        `INSERT INTO supplier_product_rates (supplier_id, product_id, local_freight, mazdoori)
         SELECT $1, product_id, local_freight, mazdoori FROM supplier_product_rates WHERE supplier_id = $2 ON CONFLICT (supplier_id, product_id) DO NOTHING`, [into_id, from_id]);
      await c.query("UPDATE bardana_moves SET party_id = $1 WHERE party_id = $2", [into_id, from_id]);
    } else if (kind === "area") {
      await c.query("UPDATE parties SET area_id = $1 WHERE area_id = $2", [into_id, from_id]);
      await c.query(`UPDATE summaries SET to_area_id = $1 WHERE to_area_id = $2 AND id IN ${draftSummaries}`, [into_id, from_id]);
      await c.query(
        `INSERT INTO product_prices (area_id, product_id, rate, incentive)
         SELECT $1, product_id, rate, incentive FROM product_prices WHERE area_id = $2 ON CONFLICT (area_id, product_id) DO NOTHING`, [into_id, from_id]);
    } else {
      await c.query(`UPDATE summary_lines SET product_id = $1 WHERE product_id = $2 AND summary_id IN ${draftSummaries}`, [into_id, from_id]);
      await c.query(
        `INSERT INTO product_prices (area_id, product_id, rate, incentive)
         SELECT area_id, $1, rate, incentive FROM product_prices WHERE product_id = $2 ON CONFLICT (area_id, product_id) DO NOTHING`, [into_id, from_id]);
      await c.query(
        `INSERT INTO supplier_product_rates (supplier_id, product_id, local_freight, mazdoori)
         SELECT supplier_id, $1, local_freight, mazdoori FROM supplier_product_rates WHERE product_id = $2 ON CONFLICT (supplier_id, product_id) DO NOTHING`, [into_id, from_id]);
    }
    await c.query(`UPDATE ${t.table} SET active = FALSE, merged_into_id = $1 WHERE id = $2`, [into_id, from_id]);
    await c.query("INSERT INTO review_merges (kind, from_id, into_id, voucher_id, created_by) VALUES ($1,$2,$3,$4,$5)", [kind, from_id, into_id, voucherId, actor.id]);
    await audit(c, actor.id, "update", t.table, from_id, { name: from.name }, { merged_into: into_id, into_name: into.name, voucher_no: voucherNo });
    return { voucher_no: voucherNo };
  });
}

/* ---------------------------------------------------------------- 3. profit differences */

export async function profitDiffs(db: Db, f: { open?: boolean; limit?: number; offset?: number; minDiff?: string | null }) {
  const where = `s.legacy_profit IS NOT NULL AND s.legacy_profit <> s.profit AND abs(s.profit - s.legacy_profit) >= $1 AND (NOT $2 OR rp.summary_id IS NULL)`;
  const p = [f.minDiff ?? "0", f.open ?? true];
  const rows = await q<{ id: number; summary_no: string; date: string; customer: string; legacy_profit: string; profit: string; diff: string; note: string | null; reviewed: boolean }>(
    `SELECT s.id, s.summary_no, s.date::text AS date, c.name AS customer, s.legacy_profit, s.profit, (s.profit - s.legacy_profit)::text AS diff,
            rp.note, rp.summary_id IS NOT NULL AS reviewed
     FROM summaries s JOIN parties c ON c.id = s.customer_id LEFT JOIN review_profit rp ON rp.summary_id = s.id
     WHERE ${where} ORDER BY abs(s.profit - s.legacy_profit) DESC, s.id LIMIT $3 OFFSET $4`, [...p, f.limit ?? 100, f.offset ?? 0], db);
  const tot = await one<{ n: number; diff: string }>(
    `SELECT count(*)::int AS n, COALESCE(sum(s.profit - s.legacy_profit), 0)::text AS diff
     FROM summaries s LEFT JOIN review_profit rp ON rp.summary_id = s.id WHERE ${where}`, p, db);
  return { rows, total: tot! };
}

export const profitReviewSchema = z.object({ summary_ids: z.array(z.coerce.number().int().positive()).min(1), note: zText(500) });

export async function markProfitReviewed(actor: Actor, input: unknown): Promise<{ marked: number }> {
  requirePermission(actor.role, "vouchers.write");
  const r = profitReviewSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  return tx(async (c) => {
    const res = await c.query(
      `INSERT INTO review_profit (summary_id, note, created_by) SELECT id, $2, $3 FROM summaries WHERE id = ANY($1) AND legacy_profit IS NOT NULL
       ON CONFLICT (summary_id) DO UPDATE SET note = COALESCE(EXCLUDED.note, review_profit.note)`, [r.data.summary_ids, r.data.note, actor.id]);
    await audit(c, actor.id, "update", "review_profit", null, null, r.data);
    return { marked: res.rowCount ?? 0 };
  });
}

/** Counts for the review home page. */
export async function reviewCounts(db: Db) {
  const x = await one<{ open6450: number; amount6450: string; profit: number }>(
    `SELECT (SELECT count(*)::int FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
              LEFT JOIN review_reassignments rr ON rr.entry_id = le.id AND NOT EXISTS (SELECT 1 FROM vouchers rv WHERE rv.reverses_id = rr.voucher_id)
              WHERE a.code = '${LEGACY_SHOP_CODE}' AND v.reverses_id IS NULL AND rr.entry_id IS NULL AND ${NOT_A_MOVE}) AS open6450,
            (SELECT COALESCE(sum(le.debit - le.credit), 0)::text FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
              WHERE a.code = '${LEGACY_SHOP_CODE}') AS amount6450,
            (SELECT count(*)::int FROM summaries s LEFT JOIN review_profit rp ON rp.summary_id = s.id
              WHERE s.legacy_profit IS NOT NULL AND s.legacy_profit <> s.profit AND rp.summary_id IS NULL) AS profit`, [], db);
  return x!;
}

