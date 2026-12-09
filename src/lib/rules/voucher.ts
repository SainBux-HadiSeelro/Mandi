/**
 * Vouchers and summary posting. Spec 02, sections 2.5 and 2.6.
 */
import { Decimal, Num, d, r2, sum, ZERO } from "./money";
import { computeSummary, SummaryHeaderInput, SummaryLineInput, TransferInput } from "./summary";

export type VoucherType = "SUM" | "REC" | "PAY" | "EXP" | "JV" | "OB" | "CHN" | "TRF" | "BRD";

export type Id = number | string;

export interface VoucherLineDraft {
  account_id: Id;
  party_id?: Id | null;
  debit: Decimal;
  credit: Decimal;
  memo?: string;
}

export interface VoucherDraft {
  type: VoucherType;
  date: string; // YYYY-MM-DD
  ref?: string; // e.g. SUM-2027-0001
  narration?: string;
  lines: VoucherLineDraft[];
}

/**
 * Accounts a summary posts to. Keys are roles; values are account ids in the
 * new database. Codes are from the old chart of accounts (spec 2.5).
 */
export interface SummaryAccountMap {
  ar: Id; // 1040 AR (customer)
  ap: Id; // 2000 AP (supplier)
  cash: Id; // 1004 Cash
  freightIncome: Id; // 4000 کرائے جمع
  incentiveReceived: Id; // 4005 انعام وصولی
  otherIncome: Id; // 4006 دیگر وصولی
  driverFreight: Id; // 4030 ڈرائور کرائہ
  incentivePaid: Id; // 4010 انعام ادایگی
  vanExpense: Id; // 4020 ڈالہ خرچہ
  mazdoori: Id; // 10000 Mazdoori
  localFreight: Id; // 10050 لوکل کرائے
  wapsi: Id; // 10060 واپسی
  packing: Id; // 10070 پیکنگ خرچہ
  otherExpense: Id; // 10080 دیگر خرچہ
}

export const SUMMARY_ACCOUNT_CODES: Record<keyof SummaryAccountMap, string> = {
  ar: "1040",
  ap: "2000",
  cash: "1004",
  freightIncome: "4000",
  incentiveReceived: "4005",
  otherIncome: "4006",
  driverFreight: "4030",
  incentivePaid: "4010",
  vanExpense: "4020",
  mazdoori: "10000",
  localFreight: "10050",
  wapsi: "10060",
  packing: "10070",
  otherExpense: "10080",
};

export interface SummaryForPosting {
  summary_no: string;
  date: string;
  customer_id: Id;
  header: SummaryHeaderInput;
  lines: SummaryLineInput[];
  transfers?: TransferInput[];
}

function pair(
  out: VoucherLineDraft[],
  amount: Decimal,
  dr: { account_id: Id; party_id?: Id | null },
  cr: { account_id: Id; party_id?: Id | null },
  memo: string,
) {
  if (amount.isZero()) return; // zero lines are skipped
  if (amount.isNegative()) {
    // A negative amount posts the other way round, so no line ever holds a negative number.
    [dr, cr] = [cr, dr];
    amount = amount.negated();
  }
  out.push({ ...dr, debit: amount, credit: ZERO, memo });
  out.push({ ...cr, debit: ZERO, credit: amount, memo });
}

/**
 * Builds the SUM voucher for one summary (spec 2.5). Balanced by construction;
 * still run assertBalanced before saving.
 */
export function buildSummaryVoucher(s: SummaryForPosting, a: SummaryAccountMap): VoucherDraft {
  const transfers = s.transfers ?? [];
  const totals = computeSummary(s.header, s.lines, transfers);
  const h = s.header;
  const L: VoucherLineDraft[] = [];
  const ar = { account_id: a.ar, party_id: s.customer_id };
  const cash = { account_id: a.cash };

  pair(L, totals.sale_total, ar, { account_id: a.freightIncome }, "Freight billed / کرایہ");
  pair(L, r2(d(h.driver_freight)), { account_id: a.driverFreight }, ar, "Driver freight / ڈرائیور کرایہ");

  // Per-unit charges, one pair per supplier and kind.
  type Kind = "return_amount" | "local_freight_amount" | "mazdoori_amount" | "packing_amount";
  const kinds: [Kind, Id, string][] = [
    ["return_amount", a.wapsi, "Wapsi / واپسی"],
    ["local_freight_amount", a.localFreight, "Local freight / لوکل کرایہ"],
    ["mazdoori_amount", a.mazdoori, "Mazdoori / مزدوری"],
    ["packing_amount", a.packing, "Packing / پیکنگ"],
  ];
  const suppliers = [...new Set(s.lines.map((l) => String(l.supplier_id)))];
  for (const [kind, account, memo] of kinds) {
    for (const sup of suppliers) {
      const amt = sum(
        s.lines.map((l, i) => (String(l.supplier_id) === sup ? totals.lines[i]![kind] : ZERO)),
      );
      const supplierId = s.lines.find((l) => String(l.supplier_id) === sup)!.supplier_id;
      pair(L, amt, { account_id: account }, { account_id: a.ap, party_id: supplierId }, memo);
    }
  }

  // Transfer returns. OPEN QUESTION: spec 2.5 has no line for these although
  // cost_lines includes them. Until spec 03/05 says otherwise, credit the
  // transfer's party in AR (or the summary customer when no party is given).
  for (const t of transfers) {
    pair(
      L,
      r2(d(t.return)),
      { account_id: a.wapsi },
      { account_id: a.ar, party_id: t.party_id ?? s.customer_id },
      "Transfer return / ٹرانسفر واپسی",
    );
  }

  pair(L, r2(d(h.incentive_paid)), { account_id: a.incentivePaid }, ar, "Incentive paid / انعام ادائیگی");
  pair(L, r2(d(h.van_expense)), { account_id: a.vanExpense }, ar, "Van expense / ڈالہ خرچہ");
  pair(L, r2(d(h.other_expense)), { account_id: a.otherExpense }, ar, "Other expense / دیگر خرچہ");
  pair(L, r2(d(h.incentive_received)), cash, { account_id: a.incentiveReceived }, "Incentive received / انعام وصولی");
  pair(L, r2(d(h.other_income)), cash, { account_id: a.otherIncome }, "Other income / دیگر وصولی");

  const v: VoucherDraft = {
    type: "SUM",
    date: s.date,
    ref: `SUM-${s.summary_no}`,
    narration: `Summary ${s.summary_no}`,
    lines: L,
  };
  assertBalanced(v);
  return v;
}

export class UnbalancedVoucherError extends Error {
  constructor(public debit: Decimal, public credit: Decimal) {
    super(`Voucher is not balanced: debit ${debit.toFixed(2)} ≠ credit ${credit.toFixed(2)}`);
    this.name = "UnbalancedVoucherError";
  }
}

export function voucherTotals(v: Pick<VoucherDraft, "lines">) {
  return { debit: sum(v.lines.map((l) => l.debit)), credit: sum(v.lines.map((l) => l.credit)) };
}

/** Throws if Σ debit ≠ Σ credit, a line is negative, both sides are set, or there are no lines. */
export function assertBalanced(v: Pick<VoucherDraft, "lines">): void {
  if (v.lines.length < 2) throw new Error("A voucher needs at least two lines");
  for (const l of v.lines) {
    if (l.debit.isNegative() || l.credit.isNegative()) throw new Error("Voucher lines cannot be negative");
    if (!l.debit.isZero() && !l.credit.isZero()) throw new Error("A voucher line is either a debit or a credit");
    if (l.debit.isZero() && l.credit.isZero()) throw new Error("A voucher line cannot be zero");
  }
  const { debit, credit } = voucherTotals(v);
  if (!debit.equals(credit)) throw new UnbalancedVoucherError(debit, credit);
}

/** Mirror voucher for a reversal: debit and credit swapped (spec 2.4). */
export function buildReversal(v: VoucherDraft, date: string): VoucherDraft {
  return {
    ...v,
    date,
    narration: `Reversal of ${v.ref ?? "voucher"}`,
    lines: v.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
  };
}

/**
 * Profit read back from a SUM voucher: revenue credits minus cost debits on the
 * summary's income and cost accounts. Must equal computeSummary(...).profit
 * (spec 2.5 check; unit-tested for every migrated summary).
 */
export function profitFromVoucher(v: Pick<VoucherDraft, "lines">, a: SummaryAccountMap): Decimal {
  const revenue = new Set([a.freightIncome, a.incentiveReceived, a.otherIncome].map(String));
  const cost = new Set(
    [a.driverFreight, a.incentivePaid, a.vanExpense, a.mazdoori, a.localFreight, a.wapsi, a.packing, a.otherExpense].map(
      String,
    ),
  );
  let p = ZERO;
  for (const l of v.lines) {
    const id = String(l.account_id);
    if (revenue.has(id)) p = p.plus(l.credit).minus(l.debit);
    if (cost.has(id)) p = p.minus(l.debit).plus(l.credit);
  }
  return p;
}

/* ---------- Simple two-sided vouchers (spec 2.6) ---------- */

interface SimpleVoucherInput {
  date: string;
  amount: Num;
  narration?: string;
}

/** REC: Dr Cash/Bank, Cr AR (customer) */
export function buildReceipt(i: SimpleVoucherInput & { cashOrBank: Id; ar: Id; customer_id: Id }): VoucherDraft {
  const L: VoucherLineDraft[] = [];
  pair(L, r2(i.amount), { account_id: i.cashOrBank }, { account_id: i.ar, party_id: i.customer_id }, i.narration ?? "Receipt / وصولی");
  return checked({ type: "REC", date: i.date, narration: i.narration, lines: L });
}

/** PAY: Dr AP (supplier or driver), Cr Cash/Bank */
export function buildPayment(i: SimpleVoucherInput & { cashOrBank: Id; ap: Id; party_id: Id }): VoucherDraft {
  const L: VoucherLineDraft[] = [];
  pair(L, r2(i.amount), { account_id: i.ap, party_id: i.party_id }, { account_id: i.cashOrBank }, i.narration ?? "Payment / ادائیگی");
  return checked({ type: "PAY", date: i.date, narration: i.narration, lines: L });
}

/** EXP: Dr the expense account, Cr Cash/Bank. Never 6450 as a catch-all. */
export function buildExpense(i: SimpleVoucherInput & { cashOrBank: Id; expenseAccount: Id; party_id?: Id | null }): VoucherDraft {
  const L: VoucherLineDraft[] = [];
  pair(L, r2(i.amount), { account_id: i.expenseAccount, party_id: i.party_id }, { account_id: i.cashOrBank }, i.narration ?? "Expense / خرچہ");
  return checked({ type: "EXP", date: i.date, narration: i.narration, lines: L });
}

function checked(v: VoucherDraft): VoucherDraft {
  if (v.lines.length === 0) throw new Error("Amount must not be 0");
  assertBalanced(v);
  return v;
}
