/**
 * Reports 6, 7, 9, 12–15 of spec 06. Each returns one table shape that the
 * print page renders, so the screen, PDF and WhatsApp copy never disagree.
 */
import { d, money, urduAmountInWords } from "@/lib/rules";
import type { Key } from "@/lib/i18n";
import { bardanaBalances } from "./bardana";
import { loadChallan } from "./challans";
import type { Db } from "./db-core";
import { one, q } from "./db-core";

export interface Col { key: string; label: Key; num?: boolean; ltr?: boolean }
type Cell = string | number | null;
export interface TableGroup { title?: string; rows: Record<string, Cell>[]; total?: Record<string, Cell> }
export interface TableSection { heading?: Key; columns: Col[]; groups: TableGroup[]; total?: Record<string, Cell> }
export interface TableReport { title: Key; subtitle?: string; meta: [Key, Cell][]; sections: TableSection[]; words?: string }

const sum = (rows: Record<string, Cell>[], key: string) => money(rows.reduce((s, r) => s.plus(d(r[key] ?? 0)), d(0)));

/** Report 6: customers who owe, grouped region → area (only regions and parties marked for the AR report). */
export async function receivablesByArea(db: Db, asOf: string, regionId: number | null): Promise<TableReport> {
  const rows = await q<{ region: string; area: string; party: string; phone: string | null; balance: string }>(
    `SELECT COALESCE(r.name, '—') AS region, COALESCE(a.name, '—') AS area, p.name AS party, COALESCE(p.mobile, p.phone) AS phone,
            sum(le.debit - le.credit)::numeric(14,2)::text AS balance
     FROM ledger_entries le JOIN accounts ac ON ac.id = le.account_id AND ac.code = '1040'
     JOIN parties p ON p.id = le.party_id LEFT JOIN areas a ON a.id = p.area_id LEFT JOIN regions r ON r.id = a.region_id
     WHERE le.date <= $1 AND p.include_in_ar AND COALESCE(r.include_in_ar, TRUE) AND ($2::int IS NULL OR r.id = $2)
     GROUP BY r.name, a.name, p.id, p.name HAVING sum(le.debit - le.credit) > 0
     ORDER BY 1, 2, 3`, [asOf, regionId], db);
  const groups = new Map<string, TableGroup>();
  for (const r of rows) {
    const k = `${r.region} · ${r.area}`;
    if (!groups.has(k)) groups.set(k, { title: k, rows: [] });
    groups.get(k)!.rows.push({ party: r.party, phone: r.phone, balance: r.balance });
  }
  for (const g of groups.values()) g.total = { balance: sum(g.rows, "balance") };
  const total = money(rows.reduce((s, r) => s.plus(r.balance), d(0)));
  return {
    title: "receivables_by_area", meta: [["as_of", asOf], ["receivable", total]],
    sections: [{ columns: [{ key: "party", label: "customer" }, { key: "phone", label: "phone", ltr: true }, { key: "balance", label: "balance", num: true }],
      groups: [...groups.values()], total: { balance: total } }],
    words: urduAmountInWords(total),
  };
}

/** Report 7: what the mandi owes suppliers, by area. */
export async function payablesByArea(db: Db, asOf: string): Promise<TableReport> {
  const rows = await q<{ area: string; party: string; phone: string | null; balance: string }>(
    `SELECT COALESCE(a.name, '—') AS area, p.name AS party, COALESCE(p.mobile, p.phone) AS phone,
            sum(le.credit - le.debit)::numeric(14,2)::text AS balance
     FROM ledger_entries le JOIN accounts ac ON ac.id = le.account_id AND ac.code = '2000'
     JOIN parties p ON p.id = le.party_id LEFT JOIN areas a ON a.id = p.area_id
     WHERE le.date <= $1 GROUP BY a.name, p.id, p.name HAVING sum(le.credit - le.debit) > 0 ORDER BY 1, 2`, [asOf], db);
  const groups = new Map<string, TableGroup>();
  for (const r of rows) {
    if (!groups.has(r.area)) groups.set(r.area, { title: r.area, rows: [] });
    groups.get(r.area)!.rows.push({ party: r.party, phone: r.phone, balance: r.balance });
  }
  for (const g of groups.values()) g.total = { balance: sum(g.rows, "balance") };
  const total = money(rows.reduce((s, r) => s.plus(r.balance), d(0)));
  return {
    title: "payables_by_area", meta: [["as_of", asOf], ["payable", total]],
    sections: [{ columns: [{ key: "party", label: "supplier" }, { key: "phone", label: "phone", ltr: true }, { key: "balance", label: "balance", num: true }],
      groups: [...groups.values()], total: { balance: total } }],
    words: urduAmountInWords(total),
  };
}

/** Report 9: summary register with totals. */
export async function summaryRegister(db: Db, f: { from: string; to: string; area: number | null; customer: number | null; status: string | null }): Promise<TableReport> {
  const rows = await q<Record<string, Cell>>(
    `SELECT s.summary_no, s.date::text AS date, a.name AS area, c.name AS customer, s.van_no, s.total_qty, s.sale_total, s.driver_freight,
            s.cost_total, s.profit, s.status
     FROM summaries s JOIN areas a ON a.id = s.to_area_id JOIN parties c ON c.id = s.customer_id
     WHERE s.date BETWEEN $1 AND $2 AND ($3::int IS NULL OR s.to_area_id = $3) AND ($4::int IS NULL OR s.customer_id = $4)
       AND ($5::text IS NULL OR ($5 = 'final' AND s.status = 'final') OR ($5 = 'draft' AND s.status <> 'final'))
     ORDER BY s.date, s.summary_no`, [f.from, f.to, f.area, f.customer, f.status || null], db);
  const total = Object.fromEntries(["total_qty", "sale_total", "driver_freight", "cost_total", "profit"].map((k) => [k, sum(rows, k)]));
  return {
    title: "summary_register", subtitle: `${f.from} — ${f.to}`, meta: [["summaries_count", rows.length], ["profit", total.profit!]],
    sections: [{
      columns: [
        { key: "summary_no", label: "summary_no", ltr: true }, { key: "date", label: "date", num: true }, { key: "area", label: "area" },
        { key: "customer", label: "customer" }, { key: "van_no", label: "van_no", ltr: true }, { key: "total_qty", label: "qty", num: true },
        { key: "sale_total", label: "sale_total", num: true }, { key: "driver_freight", label: "driver_freight", num: true },
        { key: "cost_total", label: "cost", num: true }, { key: "profit", label: "profit", num: true },
      ],
      groups: [{ rows }], total,
    }],
  };
}

/** Report 12: one challan with its summaries. */
export async function challanSheet(db: Db, id: number): Promise<TableReport | null> {
  const ch = await loadChallan(db, id);
  if (!ch) return null;
  const h = ch.header;
  const rows = ch.summaries.map((s) => ({ summary_no: s.summary_no, customer: s.customer, area: s.area, total_qty: s.total_qty, driver_freight: s.driver_freight, profit: s.profit }));
  return {
    title: "challan_sheet", subtitle: h.challan_no,
    meta: [["challan_no", h.challan_no], ["date", h.date], ["van_no", h.van_no], ["driver_phone", h.driver_phone], ["status", h.status],
      ["driver_payment", h.driver_payment], ["driver_received", h.driver_received], ["van_mazdoori", h.van_mazdoori], ["other_expense", h.other_expense],
      ["challan_profit", ch.totals.profit], ["remarks", h.remarks]],
    sections: [{
      columns: [{ key: "summary_no", label: "summary_no", ltr: true }, { key: "customer", label: "customer" }, { key: "area", label: "area" },
        { key: "total_qty", label: "qty", num: true }, { key: "driver_freight", label: "driver_freight", num: true }, { key: "profit", label: "profit", num: true }],
      groups: [{ rows }], total: { total_qty: ch.totals.qty, driver_freight: ch.totals.freight, profit: ch.totals.summaryProfit },
    }],
  };
}

/** Report 13: area rate list. */
export async function rateList(db: Db, areaId: number): Promise<TableReport | null> {
  const area = await one<{ name: string }>("SELECT name FROM areas WHERE id = $1", [areaId], db);
  if (!area) return null;
  const rows = await q<Record<string, Cell>>(
    `SELECT p.name_ur AS product, p.code, pp.rate, pp.incentive FROM product_prices pp JOIN products p ON p.id = pp.product_id
     WHERE pp.area_id = $1 AND p.active ORDER BY p.name_ur`, [areaId], db);
  return {
    title: "rate_list", subtitle: area.name, meta: [["area", area.name]],
    sections: [{ columns: [{ key: "product", label: "product" }, { key: "code", label: "code", ltr: true }, { key: "rate", label: "rate", num: true }, { key: "incentive", label: "incentive", num: true }], groups: [{ rows }] }],
  };
}

/** Report 14: drafts in a date range, oldest first, with their age in days. */
export async function unpostedSummaries(db: Db, from: string, to: string, today: string): Promise<TableReport> {
  const rows = await q<Record<string, Cell>>(
    `SELECT s.summary_no, s.date::text AS date, ($3::date - s.date) AS age, a.name AS area, c.name AS customer, s.total_qty, s.sale_total
     FROM summaries s JOIN areas a ON a.id = s.to_area_id JOIN parties c ON c.id = s.customer_id
     WHERE s.status <> 'final' AND s.date BETWEEN $1 AND $2 ORDER BY s.date, s.summary_no`, [from, to, today], db);
  return {
    title: "unposted_summaries", subtitle: `${from} — ${to}`, meta: [["summaries_count", rows.length]],
    sections: [{
      columns: [{ key: "summary_no", label: "summary_no", ltr: true }, { key: "date", label: "date", num: true }, { key: "age", label: "age_days", num: true },
        { key: "area", label: "area" }, { key: "customer", label: "customer" }, { key: "total_qty", label: "qty", num: true }, { key: "sale_total", label: "sale_total", num: true }],
      groups: [{ rows }], total: { total_qty: sum(rows, "total_qty"), sale_total: sum(rows, "sale_total") },
    }],
  };
}

/** Report 15: mazdoori by supplier, freight by van, bardana by party (final summaries only). */
export async function labourTransport(db: Db, from: string, to: string): Promise<TableReport> {
  const maz = await q<Record<string, Cell>>(
    `SELECT sp.name AS supplier, sum(l.qty)::numeric(12,2)::text AS qty, sum(l.qty * l.mazdoori)::numeric(14,2)::text AS amount
     FROM summary_lines l JOIN summaries s ON s.id = l.summary_id JOIN parties sp ON sp.id = l.supplier_id
     WHERE s.status = 'final' AND s.date BETWEEN $1 AND $2 AND l.mazdoori > 0 GROUP BY sp.id, sp.name ORDER BY sp.name`, [from, to], db);
  const vans = await q<Record<string, Cell>>(
    `SELECT COALESCE(NULLIF(s.van_no, ''), '—') AS van_no, count(*)::int AS trips, sum(s.total_qty)::numeric(12,2)::text AS qty,
            sum(s.driver_freight)::numeric(14,2)::text AS amount
     FROM summaries s WHERE s.status = 'final' AND s.date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1`, [from, to], db);
  const bard = await q<Record<string, Cell>>(
    `SELECT p.name AS party, i.name AS item,
            COALESCE(sum(l.qty) FILTER (WHERE m.direction = 'out'), 0)::numeric(12,2)::text AS out_qty,
            COALESCE(sum(l.qty) FILTER (WHERE m.direction = 'in'), 0)::numeric(12,2)::text AS in_qty
     FROM bardana_moves m JOIN bardana_move_lines l ON l.move_id = m.id JOIN parties p ON p.id = m.party_id JOIN bardana_items i ON i.id = l.item_id
     WHERE m.status <> 'cancelled' AND m.date BETWEEN $1 AND $2 GROUP BY p.name, i.name ORDER BY p.name, i.name`, [from, to], db);
  return {
    title: "labour_transport", subtitle: `${from} — ${to}`, meta: [],
    sections: [
      { heading: "mazdoori_by_supplier", columns: [{ key: "supplier", label: "supplier" }, { key: "qty", label: "qty", num: true }, { key: "amount", label: "mazdoori", num: true }],
        groups: [{ rows: maz }], total: { qty: sum(maz, "qty"), amount: sum(maz, "amount") } },
      { heading: "freight_by_van", columns: [{ key: "van_no", label: "van_no", ltr: true }, { key: "trips", label: "trips", num: true }, { key: "qty", label: "qty", num: true }, { key: "amount", label: "driver_freight", num: true }],
        groups: [{ rows: vans }], total: { trips: vans.reduce((s, r) => s + Number(r.trips), 0), qty: sum(vans, "qty"), amount: sum(vans, "amount") } },
      { heading: "bardana_by_party", columns: [{ key: "party", label: "party" }, { key: "item", label: "bardana_item" }, { key: "out_qty", label: "bardana_out", num: true }, { key: "in_qty", label: "bardana_in", num: true }],
        groups: [{ rows: bard }] },
    ],
  };
}

/** Bardana still with parties, as of a date. */
export async function bardanaBalanceReport(db: Db, asOf: string): Promise<TableReport> {
  const rows = await bardanaBalances(db, asOf);
  const groups = new Map<string, TableGroup>();
  for (const r of rows) {
    if (!groups.has(r.party)) groups.set(r.party, { title: r.party, rows: [] });
    groups.get(r.party)!.rows.push({ item: r.item, out_qty: r.out_qty, in_qty: r.in_qty, balance: r.balance });
  }
  return {
    title: "bardana_balance", meta: [["as_of", asOf]],
    sections: [{ columns: [{ key: "item", label: "bardana_item" }, { key: "out_qty", label: "bardana_out", num: true }, { key: "in_qty", label: "bardana_in", num: true }, { key: "balance", label: "balance", num: true }],
      groups: [...groups.values()] }],
  };
}

/**
 * Readable backup for paper or PDF (Settings → backup): record counts, trial balance,
 * every customer and supplier balance, and bardana with parties. The restorable
 * backup is the nightly pg_dump (scripts/backup.sh, scripts/backup-windows.bat).
 */
export async function backupReport(db: Db, asOf: string): Promise<TableReport> {
  const counts = await one<Record<string, string>>(
    `SELECT (SELECT count(*) FROM summaries)::text AS summaries, (SELECT count(*) FROM summaries WHERE status = 'final')::text AS final,
            (SELECT count(*) FROM challans)::text AS challans, (SELECT count(*) FROM vouchers)::text AS vouchers,
            (SELECT count(*) FROM parties)::text AS parties, (SELECT count(*) FROM products)::text AS products,
            (SELECT count(*) FROM areas)::text AS areas, (SELECT count(*) FROM accounts)::text AS accounts`, [], db);
  const tb = await q<{ code: string; name: string; debit: string; credit: string }>(
    `SELECT a.code, a.name, GREATEST(SUM(le.debit - le.credit), 0)::numeric(14,2)::text AS debit,
            GREATEST(SUM(le.credit - le.debit), 0)::numeric(14,2)::text AS credit
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE le.date <= $1 GROUP BY a.code, a.name HAVING SUM(le.debit - le.credit) <> 0 ORDER BY a.code`, [asOf], db);
  const partyBalances = (code: string, sign: string) => q<{ area: string; party: string; phone: string | null; balance: string }>(
    `SELECT COALESCE(a.name, '—') AS area, p.name AS party, COALESCE(p.mobile, p.phone) AS phone,
            sum(${sign})::numeric(14,2)::text AS balance
     FROM ledger_entries le JOIN accounts ac ON ac.id = le.account_id AND ac.code = $2
     JOIN parties p ON p.id = le.party_id LEFT JOIN areas a ON a.id = p.area_id
     WHERE le.date <= $1 GROUP BY a.name, p.id, p.name HAVING sum(le.debit - le.credit) <> 0 ORDER BY 1, 2`, [asOf, code], db);
  const byArea = (rows: { area: string; party: string; phone: string | null; balance: string }[]) => {
    const groups = new Map<string, TableGroup>();
    for (const r of rows) {
      if (!groups.has(r.area)) groups.set(r.area, { title: r.area, rows: [] });
      groups.get(r.area)!.rows.push({ party: r.party, phone: r.phone, balance: r.balance });
    }
    for (const g of groups.values()) g.total = { balance: sum(g.rows, "balance") };
    return [...groups.values()];
  };
  const partyCols: Col[] = [{ key: "party", label: "party" }, { key: "phone", label: "phone", ltr: true }, { key: "balance", label: "balance", num: true }];
  const customers = byArea(await partyBalances("1040", "le.debit - le.credit"));
  const suppliers = byArea(await partyBalances("2000", "le.credit - le.debit"));
  const bardana = (await bardanaBalanceReport(db, asOf)).sections[0]!;
  const c = counts ?? {};
  return {
    title: "data_backup",
    meta: [["as_of", asOf], ["summaries", c.summaries ?? "0"], ["final", c.final ?? "0"], ["challans", c.challans ?? "0"], ["vouchers", c.vouchers ?? "0"],
      ["parties", c.parties ?? "0"], ["products", c.products ?? "0"], ["areas", c.areas ?? "0"], ["accounts", c.accounts ?? "0"]],
    sections: [
      { heading: "trial_balance", columns: [{ key: "code", label: "code", ltr: true }, { key: "name", label: "account" }, { key: "debit", label: "debit", num: true }, { key: "credit", label: "credit", num: true }],
        groups: [{ rows: tb }], total: { debit: sum(tb, "debit"), credit: sum(tb, "credit") } },
      { heading: "customer_balances", columns: partyCols, groups: customers, total: { balance: sum(customers.flatMap((g) => g.rows), "balance") } },
      { heading: "supplier_balances", columns: partyCols, groups: suppliers, total: { balance: sum(suppliers.flatMap((g) => g.rows), "balance") } },
      { ...bardana, heading: "bardana_balance" },
    ],
  };
}
