/**
 * Bills: waybill (1), Mandi copy (2), Zamindar copy (3); statements (4, 5) are in statements.ts.
 * Spec 06. Each report has one data function feeding the screen, print and PDF.
 */
import { d, money, urduAmountInWords } from "@/lib/rules";
import type { Db } from "./db-core";
import { one, q } from "./db-core";
import { partyBalance } from "./ledger";
import { statement, type Kind } from "./statements";
import {
  backupReport, bardanaBalanceReport, challanSheet, labourTransport, payablesByArea, rateList, receivablesByArea, summaryRegister, unpostedSummaries,
  type TableReport,
} from "./reports-extra";

export const TABLE_REPORTS = ["receivables", "payables", "register", "challan", "ratelist", "unposted", "labour", "bardana", "backup"] as const;
export type TableReportName = (typeof TABLE_REPORTS)[number];
export const isTableReport = (r: string): r is TableReportName => (TABLE_REPORTS as readonly string[]).includes(r);

/** Data for the table-shaped reports (spec 06 #6, 7, 9, 12–15). Blank dates mean today. */
export async function tableReport(db: Db, name: TableReportName, p: Record<string, string>, today: string): Promise<TableReport | null> {
  const id = (v: string | undefined) => (Number(v) > 0 ? Number(v) : null);
  const from = p.from || today, to = p.to || today, asOf = p.as_of || today;
  switch (name) {
    case "receivables": return receivablesByArea(db, asOf, id(p.region));
    case "payables": return payablesByArea(db, asOf);
    case "register": return summaryRegister(db, { from, to, area: id(p.area), customer: id(p.customer), status: p.status || null });
    case "challan": return id(p.id) ? challanSheet(db, id(p.id)!) : null;
    case "ratelist": return id(p.area) ? rateList(db, id(p.area)!) : null;
    case "unposted": return unpostedSummaries(db, p.from || "2000-01-01", to, today);
    case "labour": return labourTransport(db, from, to);
    case "bardana": return bardanaBalanceReport(db, asOf);
    case "backup": return backupReport(db, asOf);
  }
}

export const REPORTS = {
  waybill: { perm: "reports.bills", params: ["id"] },
  mandi: { perm: "reports.bills", params: ["supplier", "from", "to"] },
  zamindar: { perm: "reports.bills", params: ["supplier", "from", "to"] },
  statement: { perm: "reports.all", params: ["party", "kind", "from", "to"] },
  receivables: { perm: "reports.all", params: ["as_of", "region"] },
  payables: { perm: "reports.all", params: ["as_of"] },
  register: { perm: "reports.all", params: ["from", "to", "area", "customer", "status"] },
  challan: { perm: "reports.bills", params: ["id"] },
  ratelist: { perm: "reports.bills", params: ["area"] },
  unposted: { perm: "reports.bills", params: ["from", "to"] },
  labour: { perm: "reports.all", params: ["from", "to"] },
  bardana: { perm: "reports.bills", params: ["as_of"] },
  backup: { perm: "admin", params: ["as_of"] },
} as const;
export type ReportName = keyof typeof REPORTS;

export async function firm(db: Db) {
  return (await one<{ firm_name_ur: string | null; firm_name_en: string | null; address_ur: string | null; bill_header: string | null; bill_footer: string | null }>(
    "SELECT firm_name_ur, firm_name_en, address_ur, bill_header, bill_footer FROM settings WHERE id = 1", [], db))!;
}

export async function waybill(db: Db, id: number) {
  const s = await one<Record<string, string | number | null> & {
    id: number; summary_no: string; date: string; status: string; customer_id: number; voucher_id: number | null;
    sale_total: string; driver_freight: string; customer_net: string; incentive_paid: string; van_expense: string;
    other_expense: string; previous_balance: string; ontime_incentive: string;
  }>(
    `SELECT s.*, a.name AS area, c.name AS customer, COALESCE(c.whatsapp, c.mobile) AS customer_whatsapp
     FROM summaries s JOIN areas a ON a.id = s.to_area_id JOIN parties c ON c.id = s.customer_id WHERE s.id = $1`, [id], db);
  if (!s) return null;
  const lines = await q<{ product: string; supplier: string; qty: string; net_price: string; line_total: string }>(
    `SELECT p.name_ur AS product, sp.name AS supplier, l.qty, l.net_price, l.line_total
     FROM summary_lines l JOIN products p ON p.id = l.product_id JOIN parties sp ON sp.id = l.supplier_id
     WHERE l.summary_id = $1 ORDER BY l.line_no, l.id`, [id], db);
  // What this bill adds to the customer's account (spec 2.5 AR lines).
  const billNet = d(s.sale_total).minus(s.driver_freight).minus(s.incentive_paid).minus(s.van_expense).minus(s.other_expense);
  const previous = s.status === "final" ? s.previous_balance : await partyBalance(db, s.customer_id, "customer", s.date as string);
  const newBalance = d(previous).plus(billNet);
  return {
    s, lines, billNet: money(billNet), previous: money(previous), newBalance: money(newBalance),
    words: urduAmountInWords(s.sale_total), newBalanceWords: urduAmountInWords(newBalance),
  };
}

export interface CopyRow { supplier_id: number; supplier: string; summary_no: string; date: string; customer: string; area: string; product: string; qty: string; mazdoori: string; mazdoori_amount: string; status: string }

/** Mandi copy: lines grouped by supplier, with qty subtotals per product (report 2). */
export async function mandiCopy(db: Db, supplierId: number | null, from: string, to: string) {
  const rows = await q<CopyRow>(
    `SELECT l.supplier_id, sp.name AS supplier, s.summary_no, s.date, c.name AS customer, a.name AS area, p.name_ur AS product,
            l.qty, l.mazdoori, round(l.qty * l.mazdoori, 2)::text AS mazdoori_amount, s.status
     FROM summary_lines l JOIN summaries s ON s.id = l.summary_id JOIN parties sp ON sp.id = l.supplier_id
     JOIN parties c ON c.id = s.customer_id JOIN areas a ON a.id = s.to_area_id JOIN products p ON p.id = l.product_id
     WHERE s.date BETWEEN $1 AND $2 AND ($3::int IS NULL OR l.supplier_id = $3)
     ORDER BY sp.name, s.date, s.summary_no, l.line_no`, [from, to, supplierId], db);
  const groups = new Map<number, { supplier: string; rows: CopyRow[]; byProduct: Map<string, string> }>();
  for (const r of rows) {
    let g = groups.get(r.supplier_id);
    if (!g) groups.set(r.supplier_id, (g = { supplier: r.supplier, rows: [], byProduct: new Map() }));
    g.rows.push(r);
    g.byProduct.set(r.product, money(d(g.byProduct.get(r.product) ?? 0).plus(r.qty)));
  }
  return [...groups.values()].map((g) => ({ ...g, byProduct: [...g.byProduct.entries()] }));
}

/** Zamindar copy: lines with mazdoori > 0, total qty and mazdoori amount per product (report 3). */
export async function zamindarCopy(db: Db, supplierId: number, from: string, to: string) {
  const supplier = await one<{ name: string; whatsapp: string | null }>("SELECT name, COALESCE(whatsapp, mobile) AS whatsapp FROM parties WHERE id = $1", [supplierId], db);
  const rows = await q<{ product: string; qty: string; amount: string }>(
    `SELECT p.name_ur AS product, sum(l.qty)::text AS qty, sum(round(l.qty * l.mazdoori, 2))::text AS amount
     FROM summary_lines l JOIN summaries s ON s.id = l.summary_id JOIN products p ON p.id = l.product_id
     WHERE l.supplier_id = $1 AND l.mazdoori > 0 AND s.date BETWEEN $2 AND $3
     GROUP BY p.name_ur ORDER BY p.name_ur`, [supplierId, from, to], db);
  const total = rows.reduce((a, r) => a.plus(r.amount), d(0));
  return { supplier, rows, total: money(total), words: urduAmountInWords(total) };
}

export async function statementReport(db: Db, partyId: number, kind: Kind, from: string | null, to: string | null) {
  const st = await statement(db, partyId, kind, from, to);
  return st && { ...st, words: urduAmountInWords(st.closing) };
}
