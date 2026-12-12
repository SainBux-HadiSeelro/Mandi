/**
 * Expenses screen: every posting to an expense account (types 6 and 8) in a
 * date range, from any voucher, plus totals by head. New expenses are EXP
 * vouchers made through createMoneyVoucher (Dr expense, Cr cash/bank).
 */
import { d, money } from "@/lib/rules";
import { q, type Db } from "./db-core";

export interface ExpenseRow { id: string; date: string; voucher_id: number; voucher_no: string; type: string; account: string; description: string | null; amount: string }
export interface ExpenseHead { account_id: number; account: string; amount: string }

// 6450 holds old unsorted postings (Review → 6450 moves them to real heads), so it is left out here.
const EXPENSE_ACCOUNTS = "a.type IN (6, 8) AND NOT a.is_cash AND NOT a.is_control AND a.code <> '6450'";

export async function expenseHeads(db: Db) {
  return q<{ value: number; label: string }>(
    `SELECT a.id AS value, a.code || ' ' || a.name AS label FROM accounts a
     WHERE a.active AND ${EXPENSE_ACCOUNTS} ORDER BY a.code`, [], db);
}

export async function expenses(db: Db, f: { from: string; to: string; account: number | null }) {
  const rows = await q<ExpenseRow>(
    `SELECT le.id::text, le.date::text, v.id AS voucher_id, v.voucher_no, v.type, a.code || ' ' || a.name AS account,
            COALESCE(le.description, v.narration) AS description, (le.debit - le.credit)::numeric(14,2)::text AS amount
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
     WHERE ${EXPENSE_ACCOUNTS} AND le.date BETWEEN $1 AND $2 AND ($3::int IS NULL OR a.id = $3)
     ORDER BY le.date DESC, le.id DESC`, [f.from, f.to, f.account], db);
  const heads = new Map<number | string, ExpenseHead>();
  const byHead = await q<ExpenseHead>(
    `SELECT a.id AS account_id, a.code || ' ' || a.name AS account, sum(le.debit - le.credit)::numeric(14,2)::text AS amount
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE ${EXPENSE_ACCOUNTS} AND le.date BETWEEN $1 AND $2 AND ($3::int IS NULL OR a.id = $3)
     GROUP BY a.id, a.code, a.name HAVING sum(le.debit - le.credit) <> 0 ORDER BY sum(le.debit - le.credit) DESC`, [f.from, f.to, f.account], db);
  for (const h of byHead) heads.set(h.account_id, h);
  const total = money(byHead.reduce((s, h) => s.plus(d(h.amount)), d(0)));
  return { rows, heads: [...heads.values()], total };
}
