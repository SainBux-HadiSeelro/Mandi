/**
 * Writing vouchers and reading balances. Spec 02 §2.5–2.9, spec 03 §3.4.
 * Ledger rows are only ever written by postVoucher(); balances are never
 * stored, always summed from ledger_entries.
 */
import { SUMMARY_ACCOUNT_CODES, assertBalanced, formatVoucherNo, money, d, type SummaryAccountMap, type VoucherDraft, type VoucherType, type Decimal } from "@/lib/rules";
import type { Db } from "./db-core";
import { one, q } from "./db-core";
import { AppError } from "./errors";

/** Next number for a counter kind in a year, taken inside the caller's transaction (no gaps on rollback). */
export async function nextCounter(db: Db, kind: string, year: number): Promise<number> {
  const r = await one<{ last: number }>(
    `INSERT INTO number_counters (kind, year, last) VALUES ($1, $2, 1)
     ON CONFLICT (kind, year) DO UPDATE SET last = number_counters.last + 1
     RETURNING last`,
    [kind, year],
    db,
  );
  return r!.last;
}

export async function nextVoucherNo(db: Db, type: VoucherType, date: string): Promise<string> {
  const year = Number(date.slice(0, 4));
  return formatVoucherNo(type, year, await nextCounter(db, `V-${type}`, year));
}

export interface PostOptions {
  voucherNo?: string;
  sourceSummaryId?: number | null;
  sourceChallanId?: number | null;
  reversesId?: number | null;
  legacyRef?: string | null;
  userId: number;
}

/** Inserts a balanced voucher and its lines. The database re-checks the balance at commit. */
export async function postVoucher(db: Db, v: VoucherDraft, o: PostOptions): Promise<{ id: number; voucher_no: string }> {
  assertBalanced(v);
  const voucherNo = o.voucherNo ?? (await nextVoucherNo(db, v.type, v.date));
  const row = await one<{ id: number }>(
    `INSERT INTO vouchers (voucher_no, type, date, narration, source_summary_id, source_challan_id, reverses_id, legacy_ref, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [voucherNo, v.type, v.date, v.narration ?? null, o.sourceSummaryId ?? null, o.sourceChallanId ?? null, o.reversesId ?? null, o.legacyRef ?? null, o.userId],
    db,
  );
  for (const l of v.lines) {
    await db.query(
      `INSERT INTO ledger_entries (voucher_id, account_id, party_id, date, debit, credit, description, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [row!.id, l.account_id, l.party_id ?? null, v.date, money(l.debit), money(l.credit), l.memo ?? null, o.userId],
    );
  }
  return { id: row!.id, voucher_no: voucherNo };
}

/** Loads a posted voucher back as a draft (for reversal). */
export async function loadVoucher(db: Db, id: number): Promise<VoucherDraft & { id: number; voucher_no: string }> {
  const v = await one<{ id: number; voucher_no: string; type: VoucherType; date: string; narration: string | null }>(
    "SELECT id, voucher_no, type, date, narration FROM vouchers WHERE id = $1",
    [id],
    db,
  );
  if (!v) throw new AppError("واؤچر نہیں ملا / Voucher not found");
  const lines = await q<{ account_id: number; party_id: number | null; debit: string; credit: string; description: string | null }>(
    "SELECT account_id, party_id, debit, credit, description FROM ledger_entries WHERE voucher_id = $1 ORDER BY id",
    [id],
    db,
  );
  return {
    id: v.id,
    voucher_no: v.voucher_no,
    type: v.type,
    date: v.date,
    ref: v.voucher_no,
    narration: v.narration ?? undefined,
    lines: lines.map((l) => ({ account_id: l.account_id, party_id: l.party_id, debit: d(l.debit), credit: d(l.credit), memo: l.description ?? undefined })),
  };
}

/** Account ids for the codes summary posting uses (spec 2.5). */
export async function summaryAccountMap(db: Db): Promise<SummaryAccountMap> {
  const codes = Object.values(SUMMARY_ACCOUNT_CODES);
  const rows = await q<{ id: number; code: string }>("SELECT id, code FROM accounts WHERE code = ANY($1)", [codes], db);
  const byCode = new Map(rows.map((r) => [r.code, r.id]));
  const out = {} as Record<keyof SummaryAccountMap, number>;
  for (const [k, code] of Object.entries(SUMMARY_ACCOUNT_CODES) as [keyof SummaryAccountMap, string][]) {
    const id = byCode.get(code);
    if (!id) throw new AppError(`کھاتہ ${code} موجود نہیں / Account ${code} is missing from the chart of accounts`);
    out[k] = id;
  }
  return out;
}

export async function accountIdByCode(db: Db, code: string): Promise<number> {
  const r = await one<{ id: number }>("SELECT id FROM accounts WHERE code = $1", [code], db);
  if (!r) throw new AppError(`کھاتہ ${code} موجود نہیں / Account ${code} is missing`);
  return r.id;
}

/** Customer: Σ(debit − credit) on AR. Supplier: Σ(credit − debit) on AP. Optional as-of date (inclusive). */
export async function partyBalance(
  db: Db,
  partyId: number,
  kind: "customer" | "supplier",
  asOf?: string | null,
  excludeVoucherId?: number | null,
): Promise<string> {
  const code = kind === "customer" ? "1040" : "2000";
  const r = await one<{ bal: string }>(
    `SELECT COALESCE(SUM(${kind === "customer" ? "le.debit - le.credit" : "le.credit - le.debit"}), 0)::numeric(14,2)::text AS bal
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE a.code = $1 AND le.party_id = $2 AND ($3::date IS NULL OR le.date <= $3)
       AND ($4::int IS NULL OR le.voucher_id <> $4)`,
    [code, partyId, asOf ?? null, excludeVoucherId ?? null],
    db,
  );
  return r!.bal;
}

/** Balance of one account by its type's sign rule (spec 2.7). */
export async function accountBalance(db: Db, accountId: number, from?: string | null, to?: string | null): Promise<string> {
  const r = await one<{ bal: string }>(
    `SELECT COALESCE(SUM(CASE WHEN a.type IN (1,5,6,8) THEN le.debit - le.credit ELSE le.credit - le.debit END), 0)::numeric(14,2)::text AS bal
     FROM accounts a LEFT JOIN ledger_entries le ON le.account_id = a.id
       AND ($2::date IS NULL OR le.date >= $2) AND ($3::date IS NULL OR le.date <= $3)
     WHERE a.id = $1`,
    [accountId, from ?? null, to ?? null],
    db,
  );
  return r!.bal;
}

export type { Decimal };
