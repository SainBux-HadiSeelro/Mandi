/**
 * Khata (party statement) with opening balance and running balance.
 * Spec 04 §4.7, reports 4 and 5. One query feeds the screen and the print/PDF.
 */
import { d, money } from "@/lib/rules";
import type { Db } from "./db-core";
import { one, q } from "./db-core";
import { partyBalance } from "./ledger";

export type Kind = "customer" | "supplier";

export interface StatementRow {
  line_no: number; date: string; voucher_id: number; voucher_no: string; description: string | null;
  debit: string; credit: string; balance: string;
}

export interface Statement {
  party: { id: number; name: string; code: string | null; mobile: string | null; whatsapp: string | null; area: string | null; is_customer: boolean; is_supplier: boolean };
  kind: Kind;
  from: string | null;
  to: string | null;
  opening: string;
  rows: StatementRow[];
  totalDebit: string;
  totalCredit: string;
  closing: string;
}

export async function statement(db: Db, partyId: number, kind: Kind, from?: string | null, to?: string | null): Promise<Statement | null> {
  const party = await one<Statement["party"]>(
    `SELECT p.id, p.name, p.code, p.mobile, COALESCE(p.whatsapp, p.mobile) AS whatsapp, a.name AS area, p.is_customer, p.is_supplier
     FROM parties p LEFT JOIN areas a ON a.id = p.area_id WHERE p.id = $1`, [partyId], db);
  if (!party) return null;
  const code = kind === "customer" ? "1040" : "2000";
  let opening = "0.00";
  if (from) {
    const dayBefore = new Date(`${from}T00:00:00Z`);
    dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
    opening = await partyBalance(db, partyId, kind, dayBefore.toISOString().slice(0, 10));
  }
  const raw = await q<{ date: string; voucher_id: number; voucher_no: string; description: string | null; debit: string; credit: string }>(
    `SELECT le.date, v.id AS voucher_id, v.voucher_no, COALESCE(le.description, v.narration) AS description, le.debit, le.credit
     FROM ledger_entries le JOIN vouchers v ON v.id = le.voucher_id JOIN accounts a ON a.id = le.account_id
     WHERE a.code = $1 AND le.party_id = $2 AND ($3::date IS NULL OR le.date >= $3) AND ($4::date IS NULL OR le.date <= $4)
     ORDER BY le.date, le.id`,
    [code, partyId, from ?? null, to ?? null], db);
  let bal = d(opening), dr = d(0), cr = d(0);
  const rows = raw.map((r, i) => {
    bal = kind === "customer" ? bal.plus(r.debit).minus(r.credit) : bal.plus(r.credit).minus(r.debit);
    dr = dr.plus(r.debit); cr = cr.plus(r.credit);
    return { ...r, line_no: i + 1, balance: money(bal) };
  });
  return { party, kind, from: from ?? null, to: to ?? null, opening, rows, totalDebit: money(dr), totalCredit: money(cr), closing: money(bal) };
}
