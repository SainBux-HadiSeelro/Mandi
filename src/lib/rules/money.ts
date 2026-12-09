/**
 * Exact decimal helpers. Money is NUMERIC(14,2), quantities NUMERIC(12,2).
 * Never use JavaScript numbers for money: always go through Decimal.
 *
 * Rounding: half-up to 2 places, applied once per line total and per
 * posted amount (the same as Access Currency fields rounded for display).
 */
import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

/** Anything we accept as a money or quantity input. Strings come from the DB driver. */
export type Num = Decimal | string | number;

export const ZERO = new Decimal(0);

export function d(v: Num | null | undefined): Decimal {
  if (v === null || v === undefined || v === "") return ZERO;
  return new Decimal(v);
}

/** Round to 2 decimals, half-up. */
export function r2(v: Num): Decimal {
  return d(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sum(values: Iterable<Num>): Decimal {
  let t = ZERO;
  for (const v of values) t = t.plus(d(v));
  return t;
}

/** Fixed 2-decimal string, the form the database expects. */
export function money(v: Num): string {
  return r2(v).toFixed(2);
}
