/**
 * Balance sign rules and net profit. Spec 02, sections 2.7 and 2.8.
 * Balances are never stored: the database layer sums ledger_entries and
 * passes the debit and credit totals here.
 */
import { Decimal, Num, d, sum } from "./money";

/** Account types, numbered as in the old chart of accounts (old QBalance). */
export enum AccountType {
  Asset = 1,
  Liability = 2,
  Equity = 3,
  Revenue = 4,
  COGS = 5,
  Expense = 6,
  OtherRevenue = 7,
  OtherExpense = 8,
}

const DEBIT_NORMAL = new Set([AccountType.Asset, AccountType.COGS, AccountType.Expense, AccountType.OtherExpense]);

export function isDebitNormal(t: AccountType): boolean {
  return DEBIT_NORMAL.has(t);
}

/** Asset, COGS, Expense, Other expense = debit − credit; the rest = credit − debit. */
export function accountBalanceFromTotals(type: AccountType, debit: Num, credit: Num): Decimal {
  return isDebitNormal(type) ? d(debit).minus(d(credit)) : d(credit).minus(d(debit));
}

/** Customer: Σ(debit − credit) on AR, positive = customer owes. Supplier: Σ(credit − debit) on AP, positive = mandi owes. */
export function partyBalanceFromTotals(kind: "customer" | "supplier", debit: Num, credit: Num): Decimal {
  return kind === "customer" ? d(debit).minus(d(credit)) : d(credit).minus(d(debit));
}

export interface AccountMovement {
  type: AccountType;
  debit: Num;
  credit: Num;
}

/** net_profit = Σ revenue (4, 7) − Σ COGS (5) − Σ expenses (6, 8), from posted vouchers only. */
export function netProfit(rows: AccountMovement[]): Decimal {
  const rev = sum(
    rows
      .filter((r) => r.type === AccountType.Revenue || r.type === AccountType.OtherRevenue)
      .map((r) => d(r.credit).minus(d(r.debit))),
  );
  const exp = sum(
    rows
      .filter((r) => r.type === AccountType.COGS || r.type === AccountType.Expense || r.type === AccountType.OtherExpense)
      .map((r) => d(r.debit).minus(d(r.credit))),
  );
  return rev.minus(exp);
}

/** Running balance per party line (old "Company Code" line numbers), computed when reading. */
export function runningBalance<T extends { debit: Num; credit: Num }>(
  rows: T[],
  kind: "customer" | "supplier",
  opening: Num = 0,
): (T & { line_no: number; balance: Decimal })[] {
  let bal = d(opening);
  return rows.map((r, i) => {
    bal = bal.plus(partyBalanceFromTotals(kind, r.debit, r.credit));
    return { ...r, line_no: i + 1, balance: bal };
  });
}
