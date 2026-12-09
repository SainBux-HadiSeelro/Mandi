/**
 * Cash book, trial balance, profit report, journal vouchers, settings and backup.
 * Spec 02 §2.6–2.8, spec 04 §4.8–4.9 and §4.12, spec 06 reports 8, 10, 11.
 */
import { z } from "zod";
import { strToU8, zipSync } from "fflate";
import { d, money, type VoucherDraft } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zDate, zId, zMoney, zRequiredId, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, pool, q, tx } from "./db-core";
import { AppError } from "./errors";
import { postVoucher } from "./ledger";

/* ---------------- cash book (report 8) ---------------- */

export async function cashBook(actor: Actor, date: string) {
  requirePermission(actor.role, "reports.all");
  const opening = await one<{ bal: string }>(
    `SELECT COALESCE(SUM(le.debit - le.credit), 0)::numeric(14,2)::text AS bal
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.is_cash AND le.date < $1`, [date]);
  const rows = await q<{ voucher_id: number; voucher_no: string; type: string; cash_account: string; other: string | null; description: string | null; received: string; paid: string }>(
    `SELECT v.id AS voucher_id, v.voucher_no, v.type, a.code || ' ' || a.name AS cash_account,
       (SELECT string_agg(DISTINCT COALESCE(p.name, oa.code || ' ' || oa.name), '، ')
          FROM ledger_entries o JOIN accounts oa ON oa.id = o.account_id LEFT JOIN parties p ON p.id = o.party_id
          WHERE o.voucher_id = v.id AND NOT oa.is_cash) AS other,
       COALESCE(le.description, v.narration) AS description, le.debit AS received, le.credit AS paid
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
     WHERE a.is_cash AND le.date = $1 ORDER BY le.id`, [date]);
  const recv = rows.reduce((s, r) => s.plus(r.received), d(0));
  const paid = rows.reduce((s, r) => s.plus(r.paid), d(0));
  return { date, opening: opening!.bal, rows, received: money(recv), paid: money(paid), closing: money(d(opening!.bal).plus(recv).minus(paid)) };
}

/* ---------------- trial balance (report 11) ---------------- */

export async function trialBalance(actor: Actor, asOf: string) {
  requirePermission(actor.role, "reports.all");
  const rows = await q<{ code: string; name: string; type: number; debit: string; credit: string }>(
    `SELECT a.code, a.name, a.type,
       GREATEST(SUM(le.debit - le.credit), 0)::numeric(14,2)::text AS debit,
       GREATEST(SUM(le.credit - le.debit), 0)::numeric(14,2)::text AS credit
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE le.date <= $1 GROUP BY a.code, a.name, a.type HAVING SUM(le.debit - le.credit) <> 0 ORDER BY a.code`, [asOf]);
  return {
    asOf, rows,
    debit: money(rows.reduce((s, r) => s.plus(r.debit), d(0))),
    credit: money(rows.reduce((s, r) => s.plus(r.credit), d(0))),
  };
}

/* ---------------- profit report (report 10) ---------------- */

export async function profitReport(actor: Actor, from: string, to: string, groupBy: "day" | "month" | "year") {
  requirePermission(actor.role, "reports.all");
  const unit = { day: "day", month: "month", year: "year" }[groupBy];
  const periods = await q<{ period: string; summaries: number; qty: string; sale: string; margin: string; net: string }>(
    `WITH m AS (
       SELECT date_trunc('${unit}', date)::date AS period, count(*)::int AS summaries, sum(total_qty) AS qty, sum(sale_total) AS sale, sum(profit) AS margin
       FROM summaries WHERE status = 'final' AND date BETWEEN $1 AND $2 GROUP BY 1),
     n AS (
       SELECT date_trunc('${unit}', le.date)::date AS period,
         SUM(CASE WHEN a.type IN (4,7) THEN le.credit - le.debit WHEN a.type IN (5,6,8) THEN le.credit - le.debit ELSE 0 END) AS net
       FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE le.date BETWEEN $1 AND $2 GROUP BY 1)
     SELECT COALESCE(m.period, n.period)::text AS period, COALESCE(m.summaries, 0) AS summaries,
       COALESCE(m.qty, 0)::text AS qty, COALESCE(m.sale, 0)::text AS sale, COALESCE(m.margin, 0)::text AS margin,
       COALESCE(n.net, 0)::numeric(14,2)::text AS net
     FROM m FULL JOIN n ON n.period = m.period ORDER BY 1`, [from, to]);
  const byAccount = await q<{ code: string; name: string; type: number; amount: string }>(
    `SELECT a.code, a.name, a.type,
       (CASE WHEN a.type IN (4,7) THEN SUM(le.credit - le.debit) ELSE SUM(le.debit - le.credit) END)::numeric(14,2)::text AS amount
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE a.type IN (4,5,6,7,8) AND le.date BETWEEN $1 AND $2 GROUP BY a.code, a.name, a.type ORDER BY a.type, a.code`, [from, to]);
  const sum = (k: "margin" | "net") => money(periods.reduce((s, r) => s.plus(r[k]), d(0)));
  const legacy6450 = byAccount.some((r) => r.code === "6450" && Number(r.amount) !== 0);
  return { from, to, groupBy, periods, byAccount, margin: sum("margin"), net: sum("net"), legacy6450 };
}

/* ---------------- journal (JV) ---------------- */

const jvLine = z.object({
  account_id: zRequiredId(),
  party_id: zId(),
  debit: zMoney(),
  credit: zMoney(),
  description: zText(200),
});
export const journalSchema = z.object({
  date: zDate(),
  narration: zText(300),
  lines: z.array(jvLine).min(2, "کم از کم دو لائنیں / At least two lines"),
});

export async function createJournal(actor: Actor, input: unknown) {
  requirePermission(actor.role, "vouchers.write");
  const r = journalSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const j = r.data;
  return tx(async (c) => {
    const draft: VoucherDraft = {
      type: "JV", date: j.date, narration: j.narration ?? undefined,
      lines: j.lines.map((l) => ({ account_id: l.account_id, party_id: l.party_id, debit: d(l.debit), credit: d(l.credit), memo: l.description ?? undefined })),
    };
    for (const [i, l] of j.lines.entries()) {
      const a = await one<{ is_control: boolean }>("SELECT is_control FROM accounts WHERE id = $1", [l.account_id], c);
      if (a?.is_control && !l.party_id) throw new AppError(`لائن ${i + 1}: پارٹی ضروری ہے / Line ${i + 1}: party is required for AR/AP`);
    }
    const v = await postVoucher(c, draft, { userId: actor.id });
    await audit(c, actor.id, "create", "vouchers", v.id, null, { ...j, voucher_no: v.voucher_no });
    return v;
  });
}

/* ---------------- settings and period lock ---------------- */

export const settingsSchema = z.object({
  firm_name_ur: zText(200), firm_name_en: zText(200), address_ur: zText(300), address_en: zText(300),
  bill_header: zText(300), bill_footer: zText(300),
  locked_until: z.preprocess((v) => (v === "" || v === undefined ? null : v), zDate().nullable()),
});

export async function updateSettings(actor: Actor, input: unknown) {
  requirePermission(actor.role, "admin");
  const r = settingsSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const s = r.data;
  await tx(async (c) => {
    const before = await one("SELECT firm_name_ur, firm_name_en, address_ur, address_en, bill_header, bill_footer, locked_until FROM settings WHERE id = 1 FOR UPDATE", [], c);
    const after = await one(
      `UPDATE settings SET firm_name_ur=$1, firm_name_en=$2, address_ur=$3, address_en=$4, bill_header=$5, bill_footer=$6, locked_until=$7
       WHERE id = 1 RETURNING firm_name_ur, firm_name_en, address_ur, address_en, bill_header, bill_footer, locked_until`,
      [s.firm_name_ur, s.firm_name_en, s.address_ur, s.address_en, s.bill_header, s.bill_footer, s.locked_until], c);
    await audit(c, actor.id, "update", "settings", 1, before, after);
  });
}

/* ---------------- backup (spec 05 §5.6) ---------------- */

const BACKUP_TABLES = [
  "users", "audit_log", "regions", "areas", "localities", "categories", "packings", "products", "product_prices", "parties",
  "supplier_product_rates", "accounts", "vouchers", "ledger_entries", "challans", "summaries", "summary_lines",
  "summary_line_splits", "transfers", "challan_summaries", "settings", "number_counters", "id_map",
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One CSV per table in a zip. Password hashes and the share secret are left out. */
export async function backupZip(actor: Actor): Promise<Uint8Array> {
  requirePermission(actor.role, "admin");
  const files: Record<string, Uint8Array> = {};
  const c = await pool().connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    for (const t of BACKUP_TABLES) {
      const res = await c.query(`SELECT * FROM ${t} ORDER BY 1`);
      const cols = res.fields.map((f) => f.name).filter((n) => n !== "password_hash" && n !== "share_secret" && n !== "logo");
      const lines = [cols.join(","), ...res.rows.map((r) => cols.map((k) => csvCell(r[k])).join(","))];
      files[`${t}.csv`] = strToU8("﻿" + lines.join("\r\n") + "\r\n");
    }
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await audit(pool(), actor.id, "create", "backup", null, null, { tables: BACKUP_TABLES.length });
  return zipSync(files, { level: 6 });
}
