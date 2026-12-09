/**
 * Moves both Access data files into the new database (spec 07).
 *
 *   scripts/export-access.sh "HAJIWAJIDDB 2021 - Copy.mdb" staging/db2019
 *   scripts/export-access.sh "HAJIWAJIDDB 2021.mdb"        staging/db2022
 *   DATABASE_URL=... npx tsx scripts/migrate-access.ts staging/db2019 staging/db2022 [--report migration-report.md]
 *              [--no-post-unposted]
 *
 * Run it on an empty, migrated database (npm run db:migrate). Everything runs in
 * one transaction: any failed check rolls the whole import back.
 *
 * What the old data looks like, and what this script does about it:
 * - Customers and Suppliers have separate id spaces; ARAPNo points at Customers on
 *   AR (1040) rows and at Suppliers on AP (2000) rows. Parties merge by normalized name.
 * - The old GL is not double-entry. Many entries are a single row (an ARJ/APJ row whose
 *   other side is a CB row on 6450 with the next GLID, or no other side at all), and
 *   batch postings often miss their cash side. Rows are imported unchanged; an APJ/ARJ
 *   row and its matching CB row are joined into one voucher; whatever still does not
 *   balance gets one line on 9990 "Legacy clearing" so every voucher balances. The
 *   report lists the clearing total per source for review.
 * - Summaries: a summary that has rows in an old batch posting (ARSM) is linked to that
 *   voucher. Unposted db2022 summaries get a new SUM voucher (legacy_ref 'auto-2026'),
 *   the fix in spec 07 §7.2. Unlinked db2019 summaries are made final without a new
 *   voucher (2019 is "fully posted" in the old books) and listed in the report.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import pg from "pg";
import {
  buildSummaryVoucher,
  computeSummary,
  d,
  money,
  SUMMARY_ACCOUNT_CODES,
  type Decimal,
  type SummaryAccountMap,
  type VoucherType,
  type SummaryHeaderInput,
} from "../src/lib/rules";
import { loadEnv } from "./load-env";

type Src = "db2019" | "db2022";
type Row = Record<string, string>;
const TAG: Record<Src, string> = { db2019: "L19", db2022: "L22" };
const CLEARING_CODE = "9990";

/* ------------------------------------------------------------------ helpers */

function readTable(dir: string, table: string): Row[] {
  const f = join(dir, `${table}.csv`);
  if (!existsSync(f)) return [];
  return parse(readFileSync(f, "utf8"), { columns: true, skip_empty_lines: true, relax_quotes: true, bom: true }) as Row[];
}

/** Trim, collapse spaces, unify Arabic/Urdu letter forms (spec 07 §7.2). */
export function normName(s: string | undefined | null): string {
  return (s ?? "")
    .replace(/[​-‏ـ]/g, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ه/g, "ہ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Access exports dates as MM/DD/YY HH:MM:SS. */
export function accessDate(s: string | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s ?? "");
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += y < 70 ? 2000 : 1900;
  return `${y}-${m[1]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
}

function accessTime(s: string | undefined): string | null {
  const m = / (\d{2}):(\d{2}):(\d{2})$/.exec(s ?? "");
  return m && !(m[1] === "00" && m[2] === "00" && m[3] === "00") ? `${m[1]}:${m[2]}` : null;
}

const num = (s: string | undefined) => money(d((s ?? "").trim() || "0"));
const txt = (s: string | undefined) => (s ?? "").trim() || null;
const DAY_PART: Record<string, string> = { صبح: "subah", دوپہر: "dopahar", شام: "shaam", رات: "raat" };

class Log {
  lines: string[] = [];
  counts = new Map<string, number>();
  add(s: string) { this.lines.push(s); }
  count(k: string, n = 1) { this.counts.set(k, (this.counts.get(k) ?? 0) + n); }
}

/* ------------------------------------------------------------------ main */

interface Ctx {
  c: pg.PoolClient;
  log: Log;
  idMap: Map<string, number>; // `${src}:${table}:${legacyId}` → new id
  userId: number | null;
}

const key = (src: Src, table: string, id: string | number) => `${src}:${table}:${id}`;

async function mapId(x: Ctx, src: Src, table: string, legacyId: string, newId: number) {
  x.idMap.set(key(src, table, legacyId), newId);
  await x.c.query(
    "INSERT INTO id_map (legacy_source, table_name, legacy_id, new_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [src, table, Number(legacyId), newId],
  );
}

async function ins(x: Ctx, table: string, row: Record<string, unknown>): Promise<number> {
  const cols = Object.keys(row);
  const r = await x.c.query(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    cols.map((k) => row[k]),
  );
  return r.rows[0].id;
}

/** Find-or-create by a normalized name; remembers ids so later sources merge into the same row. */
class ByName {
  private m = new Map<string, number>();
  get(name: string) { return this.m.get(normName(name)); }
  set(name: string, id: number) { this.m.set(normName(name), id); }
}

export async function migrateAccess(url: string, dirs: Record<Src, string>, opts: { postUnposted: boolean }) {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  pg.types.setTypeParser(1082, (v) => v);
  const c = await pool.connect();
  const log = new Log();
  const x: Ctx = { c, log, idMap: new Map(), userId: null };
  const data: Record<Src, Record<string, Row[]>> = { db2019: {}, db2022: {} };
  const tables = ["Regions", "Areas", "Locality", "Categories", "Product Description", "Products", "Prices", "SupplierPrices",
    "Customers", "Suppliers", "Chart of Accounts", "Summeries", "Summary Details", "Summary Details Sub", "Transfers",
    "Challans", "ChallanDetails", "GL TRansactions", "BardanaItems", "BardanaTrans", "BardanaTransDetails"];
  for (const src of ["db2019", "db2022"] as Src[]) for (const t of tables) data[src][t] = readTable(dirs[src], t);

  try {
    await c.query("BEGIN");
    const existing = await c.query("SELECT count(*)::int AS n FROM summaries");
    if (existing.rows[0].n > 0) throw new Error("The database already has summaries. Run the migration on an empty database.");

    /* ---------------- regions, areas, localities, categories, packings ---------------- */
    const regions = new ByName(), areas = new ByName(), locs = new ByName(), cats = new ByName(), packs = new ByName(), prods = new ByName();
    for (const r of (await c.query("SELECT id, name FROM categories")).rows) cats.set(r.name, r.id);
    for (const r of (await c.query("SELECT id, name FROM packings")).rows) packs.set(r.name.split(" / ")[0], r.id);

    for (const src of ["db2019", "db2022"] as Src[]) {
      const D = data[src];
      for (const r of D["Regions"]!) {
        const name = normName(r.RegionName) || `ریجن ${r.RegionID}`;
        let id = regions.get(name);
        if (!id) { id = await ins(x, "regions", { name, include_in_ar: true, work_day: txt(r.WorkDay), legacy_source: src, legacy_id: Number(r.RegionID) }); regions.set(name, id); }
        await mapId(x, src, "regions", r.RegionID!, id);
      }
      for (const r of D["Areas"]!) {
        const name = normName(r.Areaname) || `علاقہ ${r.AreaID} (${TAG[src]})`;
        let id = areas.get(name);
        if (!id) {
          id = await ins(x, "areas", { name, code: null, region_id: x.idMap.get(key(src, "regions", r.RegionID!)) ?? null, legacy_source: src, legacy_id: Number(r.AreaID) });
          areas.set(name, id);
          if (!normName(r.Areaname)) log.count(`${src}: areas without a name (kept as علاقہ <id>)`);
        }
        await mapId(x, src, "areas", r.AreaID!, id);
      }
      for (const r of D["Locality"]!) {
        const name = normName(r.Locality) || `محلہ ${r.ID}`;
        let id = locs.get(name);
        if (!id) { id = await ins(x, "localities", { name, legacy_source: src, legacy_id: Number(r.ID) }); locs.set(name, id); }
        await mapId(x, src, "localities", r.ID!, id);
      }
      for (const r of D["Categories"]!) {
        const name = normName(r.CategoryName);
        let id = cats.get(name);
        if (!id) { id = await ins(x, "categories", { name, legacy_source: src, legacy_id: Number(r.CategoryID) }); cats.set(name, id); }
        await mapId(x, src, "categories", r.CategoryID!, id);
      }
      for (const r of D["Product Description"]!) {
        const name = normName(r.Desc);
        let id = packs.get(name);
        if (!id) { id = await ins(x, "packings", { name, legacy_source: src, legacy_id: Number(r.ID) }); packs.set(name, id); }
        await mapId(x, src, "packings", r.ID!, id);
      }
      for (const r of D["Products"]!) {
        const name = normName(r.ProductUName).slice(0, 40) || `شے ${r.ProductID} (${TAG[src]})`;
        let id = prods.get(name);
        if (!id) {
          id = await ins(x, "products", {
            name_ur: name, code: txt(r.Code), category_id: x.idMap.get(key(src, "categories", r.CategoryID!)) ?? null,
            packing_id: x.idMap.get(key(src, "packings", r.DescrID!)) ?? null, direction: r.TypeID === "2" ? "incoming" : "outgoing",
            muqadmi: num(r.Muqadmi), legacy_source: src, legacy_id: Number(r.ProductID),
          });
          prods.set(name, id);
        }
        await mapId(x, src, "products", r.ProductID!, id);
      }
    }

    /* ---------------- chart of accounts ---------------- */
    const accByCode = new Map<string, number>();
    for (const r of (await c.query("SELECT id, code FROM accounts")).rows) accByCode.set(r.code, r.id);
    for (const src of ["db2019", "db2022"] as Src[]) {
      const rows = data[src]["Chart of Accounts"]!.filter((r) => r.Account?.trim() && (r["Account Description"]?.trim() || r["Sub Account Description"]?.trim()));
      const baseCount = new Map<string, number>();
      for (const r of rows) baseCount.set(r.Account!.trim(), (baseCount.get(r.Account!.trim()) ?? 0) + 1);
      for (const r of rows) {
        const base = r.Account!.trim();
        const sub = (r["Sub Account"] ?? "").trim();
        // Duplicate base codes (1020, 6200, 6400) keep the sub-code; unique ones keep the plain code.
        const code = baseCount.get(base)! > 1 && sub ? `${base}-${sub}` : base;
        let id = accByCode.get(code);
        if (!id) {
          const nameParts = [r["Account Description"]?.trim(), r["Sub Account Description"]?.trim()].filter(Boolean);
          id = await ins(x, "accounts", {
            code, name: nameParts.join(" / "), type: Number(r["Account Type"]) || 6, report_group: null,
            is_control: false, is_cash: false, legacy_source: src, legacy_id: Number(r.ID),
          });
          accByCode.set(code, id);
        }
        await mapId(x, src, "accounts", r.ID!, id);
      }
    }
    let clearing = accByCode.get(CLEARING_CODE);
    if (!clearing) {
      clearing = await ins(x, "accounts", { code: CLEARING_CODE, name: "پرانا ڈیٹا کلیئرنگ / Legacy clearing (review)", type: 3, report_group: "Migration" });
      accByCode.set(CLEARING_CODE, clearing);
    }
    const AR = accByCode.get("1040")!, AP = accByCode.get("2000")!;

    /* ---------------- parties ---------------- */
    const parties = new ByName();
    const partyFlags = new Map<number, { c: boolean; s: boolean }>();
    async function upsertParty(src: Src, table: "customers" | "suppliers", r: Row, idCol: string) {
      const name = normName(r.CompanyName) || `${table === "customers" ? "گاہک" : "سپلائر"} ${r[idCol]} (${TAG[src]})`;
      let id = parties.get(name);
      const isC = table === "customers", isS = table === "suppliers";
      if (!id) {
        id = await ins(x, "parties", {
          name, code: txt(r.Code)?.slice(0, 10) ?? null, contact_name: txt(r.ContactName), address: txt(r.Address), city: txt(r.City),
          area_id: x.idMap.get(key(src, "areas", r.AreaID ?? "")) ?? null,
          locality_id: x.idMap.get(key(src, "localities", r.LocalityID ?? "")) ?? null,
          phone: txt(r.Phone)?.slice(0, 24) ?? null, phone2: txt(r.Phone2)?.slice(0, 24) ?? null,
          mobile: txt(r.MoblieNo)?.slice(0, 24) ?? null, whatsapp: null,
          is_customer: isC, is_supplier: isS, include_in_ar: true, // old PrintAR/SelectAR were print-selection ticks (all 0), not "leave out of AR"
          default_local_freight: num(r.LocFreight), default_mazdoori: num(r.Mazdoori), default_return_rate: num(r.Return),
          business_type: txt(r.TypeOfBusiness), legacy_source: src, legacy_id: Number(r[idCol]),
        });
        parties.set(name, id);
        partyFlags.set(id, { c: isC, s: isS });
      } else {
        const f = partyFlags.get(id) ?? { c: false, s: false };
        if ((isC && !f.c) || (isS && !f.s)) {
          await c.query(
            `UPDATE parties SET is_customer = is_customer OR $2, is_supplier = is_supplier OR $3,
               default_return_rate = CASE WHEN $3 THEN $4 ELSE default_return_rate END,
               default_local_freight = CASE WHEN $3 THEN $5 ELSE default_local_freight END,
               default_mazdoori = CASE WHEN $3 THEN $6 ELSE default_mazdoori END WHERE id = $1`,
            [id, isC, isS, num(r.Return), num(r.LocFreight), num(r.Mazdoori)]);
          partyFlags.set(id, { c: f.c || isC, s: f.s || isS });
          log.count("parties found as both customer and supplier (merged)");
        } else log.count(`${src}: duplicate ${table} names merged into one party`);
      }
      await mapId(x, src, table, r[idCol]!, id);
      return id;
    }
    for (const src of ["db2019", "db2022"] as Src[]) {
      for (const r of data[src]["Customers"]!) await upsertParty(src, "customers", r, "CustomerID");
      for (const r of data[src]["Suppliers"]!) await upsertParty(src, "suppliers", r, "SupplierID");
    }
    /** Party for an id that is not in the old Customers/Suppliers table: one placeholder per old id. */
    async function partyFor(src: Src, table: "customers" | "suppliers", legacyId: string): Promise<number> {
      const k = key(src, table, legacyId);
      const hit = x.idMap.get(k);
      if (hit) return hit;
      const name = `${table === "customers" ? "پرانا گاہک" : "پرانا سپلائر"} ${legacyId} (${TAG[src]}, ریکارڈ موجود نہیں)`;
      const id = await ins(x, "parties", { name, is_customer: table === "customers", is_supplier: table === "suppliers", active: false, legacy_source: src, legacy_id: Number(legacyId) || null });
      x.idMap.set(k, id);
      log.count(`${src}: ${table} ids missing from the old table (placeholder party created)`);
      return id;
    }
    async function areaFor(src: Src, legacyId: string): Promise<number> {
      const hit = x.idMap.get(key(src, "areas", legacyId));
      if (hit) return hit;
      const id = await ins(x, "areas", { name: `علاقہ ${legacyId} (${TAG[src]}, ریکارڈ موجود نہیں)`, active: false, legacy_source: src, legacy_id: Number(legacyId) || null });
      x.idMap.set(key(src, "areas", legacyId), id);
      log.count(`${src}: area ids missing from the old table (placeholder area created)`);
      return id;
    }
    async function productFor(src: Src, legacyId: string): Promise<number> {
      const hit = x.idMap.get(key(src, "products", legacyId));
      if (hit) return hit;
      const id = await ins(x, "products", { name_ur: `شے ${legacyId} (${TAG[src]}, ریکارڈ نہیں)`.slice(0, 40), active: false, legacy_source: src, legacy_id: Number(legacyId) || null });
      x.idMap.set(key(src, "products", legacyId), id);
      log.count(`${src}: product ids missing from the old table (placeholder product created)`);
      return id;
    }

    /* ---------------- rates (db2022 overrides db2019) ---------------- */
    for (const src of ["db2019", "db2022"] as Src[]) {
      for (const r of data[src]["Prices"]!) {
        const area = x.idMap.get(key(src, "areas", r.AreaID!)), prod = x.idMap.get(key(src, "products", r.ProductID!));
        if (!area || !prod) { log.count(`${src}: prices skipped (area or product missing)`); continue; }
        await c.query(
          `INSERT INTO product_prices (area_id, product_id, rate, incentive, legacy_source, legacy_id) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (area_id, product_id) DO UPDATE SET rate = EXCLUDED.rate, incentive = EXCLUDED.incentive,
             legacy_source = EXCLUDED.legacy_source, legacy_id = EXCLUDED.legacy_id`,
          [area, prod, num(r.Rate), num(r.Incentive), src, Number(r.LineID)]);
      }
      for (const r of data[src]["SupplierPrices"]!) {
        const sup = x.idMap.get(key(src, "suppliers", r.SupplierID ?? "")), prod = x.idMap.get(key(src, "products", r.ProductID ?? ""));
        if (!sup || !prod) continue;
        await c.query(
          `INSERT INTO supplier_product_rates (supplier_id, product_id, local_freight, mazdoori, legacy_source) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (supplier_id, product_id) DO UPDATE SET local_freight = EXCLUDED.local_freight, mazdoori = EXCLUDED.mazdoori`,
          [sup, prod, num(r.LocFreight ?? r.LocalFreight), num(r.Mazdoori), src]);
      }
    }

    /* ---------------- challans ---------------- */
    for (const src of ["db2019", "db2022"] as Src[]) {
      for (const r of data[src]["Challans"]!) {
        const date = accessDate(r.ChallanDate);
        if (!date) { log.count(`${src}: challans without a date skipped`); continue; }
        const id = await ins(x, "challans", {
          challan_no: `${TAG[src]}-CH-${r.ChallanID}`, date, van_no: txt(r.VanNo)?.slice(0, 50) ?? null, driver_phone: txt(r.MobileNo)?.slice(0, 24) ?? null,
          remarks: txt(r.Remarks), driver_payment: num(r.DrivPayment), driver_received: num(r.DrivRec), other_expense: num(r.OtherExpense),
          van_mazdoori: num(r.SummMazdoori), status: r.Post === "1" ? "final" : "draft", legacy_source: src, legacy_id: Number(r.ChallanID),
        });
        await mapId(x, src, "challans", r.ChallanID!, id);
      }
    }

    /* ---------------- bardana (items, and the old BDI invoices as "out" moves; their GL rows come in below) ---------------- */
    const bItems = new ByName();
    for (const r of (await c.query("SELECT id, name FROM bardana_items")).rows) bItems.set(r.name, r.id);
    for (const src of ["db2019", "db2022"] as Src[]) {
      for (const r of data[src]["BardanaItems"]!) {
        const name = normName(r.BardanaName) || `باردانہ ${r.BardanaID}`;
        let id = bItems.get(name);
        if (!id) { id = await ins(x, "bardana_items", { name, legacy_source: src, legacy_id: Number(r.BardanaID) }); bItems.set(name, id); }
        await mapId(x, src, "bardana_items", r.BardanaID!, id);
      }
      const linesByTr = new Map<string, Row[]>();
      for (const l of data[src]["BardanaTransDetails"]!) linesByTr.set(l.TRID!, [...(linesByTr.get(l.TRID!) ?? []), l]);
      for (const r of data[src]["BardanaTrans"]!) {
        const date = accessDate(r.TRDate);
        const lines = (linesByTr.get(r.TRID!) ?? []).filter((l) => Number(l.Quantity) > 0);
        if (!date || lines.length === 0) { log.count(`${src}: bardana entries skipped (no date or no lines)`); continue; }
        const party = await partyFor(src, "customers", r.CustomerID || "0");
        const supplier = r.SupplierID && r.SupplierID !== "0" ? await partyFor(src, "suppliers", r.SupplierID) : null;
        const supName = supplier ? (await c.query("SELECT name FROM parties WHERE id = $1", [supplier])).rows[0]?.name : null;
        const mid = await ins(x, "bardana_moves", {
          move_no: `${TAG[src]}-BR-${r.TRID}`, date, party_id: party, direction: "out",
          remarks: [txt(r.InvType), supName].filter(Boolean).join(" · ") || null, legacy_source: src, legacy_id: Number(r.TRID),
        });
        for (const l of lines) {
          const item = x.idMap.get(key(src, "bardana_items", l.BardanaID ?? "")) ?? null;
          if (!item) { log.count(`${src}: bardana lines skipped (item missing)`); continue; }
          await ins(x, "bardana_move_lines", { move_id: mid, item_id: item, qty: num(l.Quantity), rate: num(l.UnitPrice || l.InvRate), legacy_source: src, legacy_id: Number(l.LID) });
        }
        log.count(`${src}: bardana entries imported`);
      }
    }

    /* ---------------- summaries, lines, splits, transfers ---------------- */
    const summaryInfo = new Map<number, { src: Src; legacyId: string; post: boolean; storedProfit: string; header: SummaryHeaderInput; customer: number; date: string; no: string }>();
    const profitDiffs: string[] = [];
    const sums: Record<Src, { count: number; legacy: Decimal; recomputed: Decimal; lines: number; splits: number; orphans: string[] }> = {
      db2019: { count: 0, legacy: d(0), recomputed: d(0), lines: 0, splits: 0, orphans: [] },
      db2022: { count: 0, legacy: d(0), recomputed: d(0), lines: 0, splits: 0, orphans: [] },
    };
    for (const src of ["db2019", "db2022"] as Src[]) {
      const D = data[src];
      const linesBySummary = new Map<string, Row[]>();
      const summaryIds = new Set(D["Summeries"]!.map((r) => r.SummaryID!));
      for (const l of D["Summary Details"]!) {
        if (!summaryIds.has(l.SummaryID!)) { sums[src].orphans.push(`line ${l.LineID} → summary ${l.SummaryID}`); continue; }
        const a = linesBySummary.get(l.SummaryID!) ?? [];
        a.push(l);
        linesBySummary.set(l.SummaryID!, a);
      }
      const splitsByLine = new Map<string, Row[]>();
      for (const s of D["Summary Details Sub"]!) {
        const a = splitsByLine.get(s.LineID!) ?? [];
        a.push(s);
        splitsByLine.set(s.LineID!, a);
      }
      const transfersBySummary = new Map<string, Row[]>();
      for (const t of D["Transfers"]!) {
        const a = transfersBySummary.get(t.SummaryID!) ?? [];
        a.push(t);
        transfersBySummary.set(t.SummaryID!, a);
      }

      for (const s of D["Summeries"]!) {
        const date = accessDate(s.SummaryDate);
        if (!date) { log.add(`- ${src} summary ${s.SummaryID}: no date, skipped`); continue; }
        const lines = linesBySummary.get(s.SummaryID!) ?? [];
        const transfers = transfersBySummary.get(s.SummaryID!) ?? [];
        const customer = await partyFor(src, "customers", s.CustomerID!);
        const area = await areaFor(src, s.ToCity!);
        const lineInputs = [] as { supplier_id: number; product_id: number; qty: string; unit_price: string; return_rate: string; local_freight: string; mazdoori: string; packing: string; incentive: string; legacy: Row }[];
        for (const l of lines) {
          lineInputs.push({
            supplier_id: await partyFor(src, "suppliers", l.SupplierID!), product_id: await productFor(src, l.ProductID!),
            qty: num(l.Quantity), unit_price: num(l.UnitPrice), return_rate: num(l.Return), local_freight: num(l.LocFreight),
            mazdoori: num(l.Mazdoori), packing: num(l.Packing), incentive: num(l.Incentive), legacy: l,
          });
        }
        const transferInputs = [] as { from_party_id: number | null; serial: string; qty: string; freight: string; return_amount: string; legacy: Row }[];
        for (const t of transfers) {
          transferInputs.push({
            from_party_id: t.CompanyID && t.CompanyID !== "0" ? await partyFor(src, "customers", t.CompanyID) : null,
            serial: (txt(t.Serial) ?? `T${t.ID}`).slice(0, 50), qty: num(t.Quantity), freight: num(t.Freight), return_amount: num(t.Return), legacy: t,
          });
        }
        const header = {
          driver_freight: num(s.DrivFreight), incentive_paid: num(s.Incentive), incentive_received: num(s.IncentiveRec),
          van_expense: num(s.VanExpense), other_expense: num(s.OtherExpense), other_income: num(s.OtherIncome), driver_payment: num(s.DrivPayment),
        };
        const totals = computeSummary(header, lineInputs, transferInputs.map((t) => ({ party_id: t.from_party_id, freight: t.freight, return: t.return_amount })));
        const storedProfit = num(s.PLoss);
        if (money(totals.profit) !== storedProfit) profitDiffs.push(`| ${src} | ${s.SummaryID} | ${date} | ${storedProfit} | ${money(totals.profit)} |`);
        sums[src].count++;
        sums[src].legacy = sums[src].legacy.plus(storedProfit);
        sums[src].recomputed = sums[src].recomputed.plus(totals.profit);

        const summaryNo = `${TAG[src]}-${s.SummaryID}`;
        const id = await ins(x, "summaries", {
          summary_no: summaryNo, date, with_summary: s.Type_ID !== "2", to_area_id: area, from_city: txt(s.FromCity), customer_id: customer,
          van_no: txt(s.VanNo)?.toUpperCase().slice(0, 15) ?? null, driver_name: txt(s.DriverName), arrival_date: accessDate(s.ArivalDate),
          arrival_time: accessTime(s.ArivalTime), day_part: DAY_PART[normName(s.DayIght)] ?? null, comments: txt(s.Comments),
          ...header,
          driver_freight_zero_reason: Number(header.driver_freight) === 0 ? "Access میں ڈرائیور کرایہ 0 تھا / 0 in Access" : null,
          ontime_incentive: num(s.TempIncen), total_qty: money(totals.total_qty), sale_total: money(totals.sale_total),
          cost_total: money(totals.cost_total), customer_net: money(totals.customer_net), profit: money(totals.profit),
          legacy_profit: storedProfit, previous_balance: num(s.PreBal), status: "draft",
          challan_id: x.idMap.get(key(src, "challans", s.ChallanID ?? "")) ?? null, printed_at: s.PrintInv === "1" ? `${date}T00:00:00+05:00` : null,
          legacy_source: src, legacy_id: Number(s.SummaryID),
        });
        await mapId(x, src, "summaries", s.SummaryID!, id);
        summaryInfo.set(id, { src, legacyId: s.SummaryID!, post: s.Post === "1", storedProfit, header, customer, date, no: summaryNo });

        for (const [i, l] of lineInputs.entries()) {
          const t = totals.lines[i]!;
          const lid = await ins(x, "summary_lines", {
            summary_id: id, line_no: i + 1, product_id: l.product_id, supplier_id: l.supplier_id, qty: l.qty, unit_price: l.unit_price,
            return_rate: l.return_rate, local_freight: l.local_freight, mazdoori: l.mazdoori, packing: l.packing, incentive: l.incentive,
            net_price: money(t.net_price), line_cost: money(t.line_cost), line_total: money(t.line_total), legacy_source: src, legacy_id: Number(l.legacy.LineID),
          });
          sums[src].lines++;
          for (const sp of splitsByLine.get(l.legacy.LineID!) ?? []) {
            await ins(x, "summary_line_splits", {
              line_id: lid, customer_id: sp.CustomerID && sp.CustomerID !== "0" ? await partyFor(src, "customers", sp.CustomerID) : null,
              qty: num(sp.Quantity), balance_qty: num(sp.Bal_Quantity), transferred_qty: num(sp.Transf_Quantity), bata_no: txt(sp.BataNo)?.slice(0, 10) ?? null,
              legacy_source: src,
            });
            sums[src].splits++;
          }
        }
        for (const t of transferInputs) {
          await ins(x, "transfers", { summary_id: id, from_party_id: t.from_party_id, serial: t.serial, qty: t.qty, freight: t.freight, return_amount: t.return_amount, legacy_source: src, legacy_id: Number(t.legacy.ID) });
        }
      }
      for (const r of data[src]["ChallanDetails"]!) {
        const ch = x.idMap.get(key(src, "challans", r.ChallanID!)), sm = x.idMap.get(key(src, "summaries", r.SummaryID!));
        if (!ch || !sm) { log.count(`${src}: challan details skipped (challan or summary missing)`); continue; }
        await c.query("INSERT INTO challan_summaries (challan_id, summary_id, legacy_source) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ch, sm, src]);
      }
    }

    /* ---------------- GL → vouchers ---------------- */
    const voucherNos = new Set<string>();
    const voucherForSummary = new Map<number, { voucherId: number; rows: number }>();
    const clearingTotals: Record<Src, { n: number; amount: Decimal }> = { db2019: { n: 0, amount: d(0) }, db2022: { n: 0, amount: d(0) } };
    const glCounts: Record<Src, { rows: number; skippedZero: number; vouchers: number; paired: number }> = {
      db2019: { rows: 0, skippedZero: 0, vouchers: 0, paired: 0 }, db2022: { rows: 0, skippedZero: 0, vouchers: 0, paired: 0 },
    };
    const oldPartyBalance = new Map<number, Decimal>(); // new party id → old AR (Dr−Cr) / AP (Cr−Dr) per kind
    const balKey = (party: number, kind: "ar" | "ap") => party * 2 + (kind === "ar" ? 0 : 1);

    for (const src of ["db2019", "db2022"] as Src[]) {
      const rows = data[src]["GL TRansactions"]!;
      const groups = new Map<string, Row[]>();
      for (const r of rows) {
        glCounts[src].rows++;
        const k = r.GLID?.trim() || `BB-${accessDate(r.TransactionDate) ?? "nodate"}`;
        const a = groups.get(k) ?? [];
        a.push(r);
        groups.set(k, a);
      }
      // Join a single-row ARJ/APJ voucher with the single-row CB voucher that holds its other side.
      const amountOf = (r: Row) => d(r.Debit || "0").minus(d(r.Credit || "0"));
      const singles = [...groups.entries()].filter(([, rs]) => rs.length === 1);
      const cbIndex = new Map<string, string[]>();
      for (const [k, rs] of singles) {
        const r = rs[0]!;
        if (r.GLEntry !== "CB") continue;
        const ik = `${accessDate(r.TransactionDate)}|${amountOf(r).negated().toFixed(2)}`;
        cbIndex.set(ik, [...(cbIndex.get(ik) ?? []), k]);
      }
      for (const [k, rs] of singles) {
        const r = rs[0]!;
        if (r.GLEntry !== "ARJ" && r.GLEntry !== "APJ") continue;
        if (!groups.has(k)) continue;
        const ik = `${accessDate(r.TransactionDate)}|${amountOf(r).toFixed(2)}`;
        const cands = (cbIndex.get(ik) ?? []).filter((ck) => groups.has(ck));
        // Prefer the CB voucher with the next GLID (the old app wrote them one after the other).
        const seq = (g: string) => Number(g.split("-")[1] ?? 0);
        const best = cands.sort((a, b) => Math.abs(seq(a) - seq(k) - 1) - Math.abs(seq(b) - seq(k) - 1))[0];
        if (best) {
          groups.set(k, [...rs, ...groups.get(best)!]);
          groups.delete(best);
          cbIndex.set(ik, cands.filter((c2) => c2 !== best));
          glCounts[src].paired++;
        }
      }

      const accMapOld = (oldId: string) => x.idMap.get(key(src, "accounts", oldId));
      for (const [glid, rs] of groups) {
        const date = accessDate(rs.find((r) => accessDate(r.TransactionDate))?.TransactionDate);
        if (!date) { log.count(`${src}: GL rows without a date skipped`, rs.length); continue; }
        const entries = new Set(rs.map((r) => r.GLEntry || ""));
        const hasSummary = rs.some((r) => r.ARSM && r.ARSM !== "0");
        let type: VoucherType;
        if (entries.has("ARBB") || entries.has("APBB") || entries.has("BB") || entries.has("B")) type = "OB";
        else if (entries.has("BDI")) type = "BRD";
        else if (entries.has("")) type = hasSummary ? "SUM" : "CHN";
        else if (entries.has("ARJ")) type = "REC";
        else if (entries.has("APJ")) type = "PAY";
        else type = "EXP";

        const lines: { account_id: number; party_id: number | null; debit: Decimal; credit: Decimal; description: string | null; arsm: string | null }[] = [];
        for (const r of rs) {
          const dr = d(money(d(r.Debit || "0"))), cr = d(money(d(r.Credit || "0"))); // round to paisa first so lines and checks agree
          if (dr.isZero() && cr.isZero()) { glCounts[src].skippedZero++; continue; }
          let account = accMapOld(r["Account ID"]!);
          if (!account) { log.count(`${src}: GL rows on an unknown account (posted to 9990)`); account = clearing; }
          let party: number | null = null;
          if (account === AR) party = await partyFor(src, "customers", r.ARAPNo || "0");
          else if (account === AP) party = await partyFor(src, "suppliers", r.ARAPNo || "0");
          // A row with both sides set becomes its net (none in the data, but stay safe).
          const net = dr.minus(cr);
          lines.push({ account_id: account, party_id: party, debit: net.gt(0) ? net : d(0), credit: net.lt(0) ? net.negated() : d(0), description: txt(r.Source)?.slice(0, 500) ?? null, arsm: r.ARSM && r.ARSM !== "0" ? r.ARSM : null });
          if (party !== null) {
            const kind = account === AR ? "ar" : "ap";
            const k2 = balKey(party, kind);
            oldPartyBalance.set(k2, (oldPartyBalance.get(k2) ?? d(0)).plus(kind === "ar" ? net : net.negated()));
          }
        }
        if (lines.length === 0) continue;
        const diff = lines.reduce((s, l) => s.plus(l.debit).minus(l.credit), d(0));
        if (!diff.isZero()) {
          lines.push({ account_id: clearing, party_id: null, debit: diff.lt(0) ? diff.negated() : d(0), credit: diff.gt(0) ? diff : d(0), description: "Migration: the old entry had no other side", arsm: null });
          clearingTotals[src].n++;
          clearingTotals[src].amount = clearingTotals[src].amount.plus(diff);
        }
        if (lines.length === 1) continue; // cannot happen after balancing, kept for type safety
        let vno = `${type}-${TAG[src]}-${glid.replace(/^-+/, "")}`.slice(0, 20);
        for (let n = 2; voucherNos.has(vno); n++) vno = `${type}-${TAG[src]}-${glid.replace(/^-+/, "")}`.slice(0, 17) + `-${n}`;
        voucherNos.add(vno);
        const vid = await ins(x, "vouchers", {
          voucher_no: vno, type, date, narration: rs.find((r) => r.Operation?.trim())?.Operation?.trim() ?? txt(rs[0]!.Source)?.slice(0, 200) ?? null,
          legacy_ref: glid.slice(0, 15), legacy_source: src, legacy_id: Number(rs[0]!.TransactionID) || null,
        });
        glCounts[src].vouchers++;
        const perSummary = new Map<string, number>();
        for (const l of lines) {
          await c.query(
            "INSERT INTO ledger_entries (voucher_id, account_id, party_id, date, debit, credit, description, legacy_source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
            [vid, l.account_id, l.party_id, date, money(l.debit), money(l.credit), l.description, src]);
          if (l.arsm) perSummary.set(l.arsm, (perSummary.get(l.arsm) ?? 0) + 1);
        }
        for (const [arsm, n] of perSummary) {
          const sid = x.idMap.get(key(src, "summaries", arsm));
          if (!sid) continue;
          const cur = voucherForSummary.get(sid);
          if (!cur || n > cur.rows) voucherForSummary.set(sid, { voucherId: vid, rows: n });
        }
      }
    }

    /* ---------------- summary status and posting ---------------- */
    const accountMap = {} as Record<keyof SummaryAccountMap, number>;
    for (const [k, code] of Object.entries(SUMMARY_ACCOUNT_CODES) as [keyof SummaryAccountMap, string][]) {
      const id = accByCode.get(code);
      if (!id) throw new Error(`account ${code} missing`);
      accountMap[k] = id;
    }
    const posting = { linked: 0, autoPosted: 0, unlinked2019: [] as string[], postedFlagNoGl: 0 };
    for (const [id, info] of summaryInfo) {
      const linked = voucherForSummary.get(id);
      if (linked) {
        await c.query("UPDATE summaries SET status = 'final', voucher_id = $2 WHERE id = $1", [id, linked.voucherId]);
        posting.linked++;
        continue;
      }
      if (info.post) posting.postedFlagNoGl++;
      if (info.src === "db2022" && opts.postUnposted) {
        const lines = (await c.query("SELECT product_id, supplier_id, qty, unit_price, return_rate, local_freight, mazdoori, packing FROM summary_lines WHERE summary_id = $1 ORDER BY line_no", [id])).rows;
        const transfers = (await c.query("SELECT from_party_id AS party_id, freight, return_amount AS return FROM transfers WHERE summary_id = $1", [id])).rows;
        if (lines.length === 0 && transfers.length === 0) {
          await c.query("UPDATE summaries SET status = 'final' WHERE id = $1", [id]);
          log.count("db2022: summaries without lines (final, nothing to post)");
          continue;
        }
        const draft = buildSummaryVoucher({ summary_no: info.no, date: info.date, customer_id: info.customer, header: info.header, lines, transfers }, accountMap);
        if (draft.lines.length === 0) { await c.query("UPDATE summaries SET status = 'final' WHERE id = $1", [id]); continue; }
        const vid = await ins(x, "vouchers", { voucher_no: `SUM-${info.no}`, type: "SUM", date: info.date, narration: `Summary ${info.no} (posted by migration)`, source_summary_id: id, legacy_ref: "auto-2026", legacy_source: "db2022" });
        for (const l of draft.lines) {
          await c.query("INSERT INTO ledger_entries (voucher_id, account_id, party_id, date, debit, credit, description, legacy_source) VALUES ($1,$2,$3,$4,$5,$6,$7,'db2022')",
            [vid, l.account_id, l.party_id ?? null, info.date, money(l.debit), money(l.credit), l.memo ?? null]);
        }
        await c.query("UPDATE summaries SET status = 'final', voucher_id = $2 WHERE id = $1", [id, vid]);
        posting.autoPosted++;
      } else {
        await c.query("UPDATE summaries SET status = 'final' WHERE id = $1", [id]);
        if (info.src === "db2019") posting.unlinked2019.push(info.no);
        else log.count("db2022: summaries left without a voucher (--no-post-unposted)");
      }
    }

    /* ---------------- number counters: new numbers start after migrated ones ---------------- */
    // Migrated summaries use L19-/L22- numbers, so new yearly numbers can start at 1.

    /* ---------------- checks (spec 07 §7.3) ---------------- */
    const checks: { name: string; expected: string; actual: string; ok: boolean }[] = [];
    const check = (name: string, expected: unknown, actual: unknown) => checks.push({ name, expected: String(expected), actual: String(actual), ok: String(expected) === String(actual) });
    for (const src of ["db2019", "db2022"] as Src[]) {
      const D = data[src];
      check(`${src}: summaries`, D["Summeries"]!.length, sums[src].count);
      check(`${src}: summary lines (old minus orphans)`, D["Summary Details"]!.length - sums[src].orphans.length, sums[src].lines);
      const summaryIdSet = new Set(D["Summeries"]!.map((r) => r.SummaryID));
      const importedLineIds = new Set(D["Summary Details"]!.filter((l) => summaryIdSet.has(l.SummaryID)).map((l) => l.LineID));
      check(`${src}: splits on imported lines`, D["Summary Details Sub"]!.filter((s) => importedLineIds.has(s.LineID)).length, sums[src].splits);
      check(`${src}: Σ stored profit (old PLoss) kept in legacy_profit`, money(D["Summeries"]!.reduce((a, s) => a.plus(num(s.PLoss)), d(0))), money(sums[src].legacy));
    }
    const unb = await c.query(`SELECT count(*)::int AS n FROM (SELECT voucher_id FROM ledger_entries GROUP BY voucher_id HAVING sum(debit) <> sum(credit)) x`);
    check("every voucher: Σ debit = Σ credit (unbalanced vouchers)", 0, unb.rows[0].n);
    const tb = await c.query("SELECT sum(debit)::text AS d, sum(credit)::text AS c FROM ledger_entries");
    check("trial balance: debits = credits", money(tb.rows[0].d ?? 0), money(tb.rows[0].c ?? 0));
    // Party balances from the imported old rows (no auto-2026 vouchers) equal the old AR/AP rows per party.
    const newBal = await c.query(
      `SELECT le.party_id, a.code, sum(le.debit - le.credit)::text AS dc FROM ledger_entries le
       JOIN accounts a ON a.id = le.account_id JOIN vouchers v ON v.id = le.voucher_id
       WHERE a.code IN ('1040','2000') AND v.legacy_ref IS DISTINCT FROM 'auto-2026' GROUP BY le.party_id, a.code`);
    let mismatches = 0;
    const seen = new Set<number>();
    for (const r of newBal.rows) {
      const kind = r.code === "1040" ? "ar" : "ap";
      const k2 = balKey(r.party_id, kind);
      seen.add(k2);
      const nb = kind === "ar" ? d(r.dc) : d(r.dc).negated();
      if (!nb.equals(oldPartyBalance.get(k2) ?? d(0))) mismatches++;
    }
    for (const [k2, v] of oldPartyBalance) if (!seen.has(k2) && !v.isZero()) mismatches++;
    check("party balances (before newly posted summaries) equal the old ledger per party", 0, mismatches);

    const failed = checks.filter((ch) => !ch.ok);

    /* ---------------- report ---------------- */
    const after = await c.query(
      `SELECT p.name, sum(le.debit - le.credit) FILTER (WHERE v.legacy_ref IS DISTINCT FROM 'auto-2026')::numeric(14,2)::text AS before,
              sum(le.debit - le.credit)::numeric(14,2)::text AS after
       FROM ledger_entries le JOIN accounts a ON a.id = le.account_id AND a.code = '1040'
       JOIN vouchers v ON v.id = le.voucher_id JOIN parties p ON p.id = le.party_id
       GROUP BY p.name ORDER BY abs(sum(le.debit - le.credit)) DESC LIMIT 25`);
    const r: string[] = [];
    r.push(`# Migration report`, ``, `Run at ${new Date().toISOString()}. ${failed.length ? `**${failed.length} check(s) failed; nothing was saved.**` : "All checks passed."}`, ``);
    r.push(`## Checks (spec 07 §7.3)`, ``, `| Check | Expected | Actual | |`, `| --- | --- | --- | --- |`);
    for (const ch of checks) r.push(`| ${ch.name} | ${ch.expected} | ${ch.actual} | ${ch.ok ? "✓" : "✗"} |`);
    r.push(``, `## Counts`, ``);
    for (const src of ["db2019", "db2022"] as Src[]) {
      r.push(`- ${src}: ${sums[src].count} summaries, ${sums[src].lines} lines, ${sums[src].splits} splits; Σ old PLoss ${money(sums[src].legacy)}, Σ recomputed profit ${money(sums[src].recomputed)}`);
      r.push(`- ${src}: ${glCounts[src].rows} GL rows → ${glCounts[src].vouchers} vouchers (${glCounts[src].paired} ARJ/APJ rows joined with their CB row; ${glCounts[src].skippedZero} zero rows skipped)`);
      r.push(`- ${src}: ${clearingTotals[src].n} old entries had no other side; Σ put on 9990 Legacy clearing: ${money(clearingTotals[src].amount)} (debit − credit of the old rows)`);
      if (sums[src].orphans.length) r.push(`- ${src}: orphan summary lines dropped: ${sums[src].orphans.join("; ")}`);
    }
    r.push(`- Summaries linked to an old batch voucher: ${posting.linked}`);
    r.push(`- db2022 summaries posted now (legacy_ref auto-2026): ${posting.autoPosted}`);
    r.push(`- Summaries with Post = True in Access but no rows in the old GL: ${posting.postedFlagNoGl}`);
    r.push(`- db2019 summaries not in the old GL (made final, no new voucher): ${posting.unlinked2019.length}${posting.unlinked2019.length ? ` — ${posting.unlinked2019.slice(0, 40).join(", ")}${posting.unlinked2019.length > 40 ? " …" : ""}` : ""}`);
    for (const [k, v] of log.counts) r.push(`- ${k}: ${v}`);
    for (const l of log.lines) r.push(l);
    r.push(``, `## Customers with the largest balances (before → after posting the old unposted summaries)`, ``, `| Customer | Before | After |`, `| --- | --- | --- |`);
    for (const a of after.rows) r.push(`| ${a.name} | ${a.before ?? "0.00"} | ${a.after} |`);
    r.push(``, `## Summaries whose stored profit differs from the recomputed value (${profitDiffs.length})`, ``, `| Source | Old id | Date | Old PLoss | Recomputed |`, `| --- | --- | --- | --- | --- |`, ...profitDiffs);
    const report = r.join("\n") + "\n";

    if (failed.length) {
      await c.query("ROLLBACK");
      return { ok: false, report, checks };
    }
    await c.query("COMMIT");
    return { ok: true, report, checks };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  loadEnv();
  const args = process.argv.slice(2);
  const positional = args.filter((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--report");
  const reportPath = args.includes("--report") ? args[args.indexOf("--report") + 1]! : "migration-report.md";
  if (positional.length !== 2 || !process.env.DATABASE_URL) {
    console.error("usage: DATABASE_URL=... tsx scripts/migrate-access.ts <db2019 csv dir> <db2022 csv dir> [--report file] [--no-post-unposted]");
    process.exit(1);
  }
  migrateAccess(process.env.DATABASE_URL, { db2019: positional[0]!, db2022: positional[1]! }, { postUnposted: !args.includes("--no-post-unposted") })
    .then((res) => {
      writeFileSync(reportPath, res.report);
      console.log(res.ok ? `migration committed; report: ${reportPath}` : `migration rolled back (checks failed); report: ${reportPath}`);
      for (const ch of res.checks) console.log(`${ch.ok ? "✓" : "✗"} ${ch.name}: expected ${ch.expected}, got ${ch.actual}`);
      process.exit(res.ok ? 0 : 2);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
