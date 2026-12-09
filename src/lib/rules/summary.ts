/**
 * Summary (old `Summeries`) line and total formulas. Spec 02, sections 2.2 and 2.3.
 * Pure functions: no database, no UI. The server always recomputes with these
 * before saving; the screen may call them for a live preview.
 */
import { Decimal, Num, d, r2, sum, ZERO } from "./money";

export interface SummaryLineInput {
  supplier_id: number | string;
  product_id: number | string;
  qty: Num;
  /** Fare per unit for (product, destination area). Old Prices.Rate / UnitPrice */
  unit_price: Num;
  /** Wapsi per unit, default from the supplier. Old Suppliers.Return / Return */
  return_rate?: Num;
  /** Old LocFreight, default from supplier_product_rates */
  local_freight?: Num;
  /** Old Mazdoori, default from supplier_product_rates */
  mazdoori?: Num;
  /** Old Packing */
  packing?: Num;
}

export interface LineResult {
  net_price: Decimal; // old NetPrice
  line_cost: Decimal; // old COGS (per unit)
  line_total: Decimal; // qty × net_price, rounded to 2 places
  /** qty × each per-unit charge, rounded; used for posting */
  return_amount: Decimal;
  local_freight_amount: Decimal;
  mazdoori_amount: Decimal;
  packing_amount: Decimal;
  cost_amount: Decimal; // sum of the four amounts above
}

export function computeLine(line: SummaryLineInput): LineResult {
  const qty = d(line.qty);
  const ret = d(line.return_rate);
  const loc = d(line.local_freight);
  const maz = d(line.mazdoori);
  const pack = d(line.packing);

  const line_cost = ret.plus(loc).plus(maz).plus(pack);
  const net_price = d(line.unit_price).plus(line_cost);

  const return_amount = r2(qty.times(ret));
  const local_freight_amount = r2(qty.times(loc));
  const mazdoori_amount = r2(qty.times(maz));
  const packing_amount = r2(qty.times(pack));

  return {
    net_price,
    line_cost,
    line_total: r2(qty.times(net_price)),
    return_amount,
    local_freight_amount,
    mazdoori_amount,
    packing_amount,
    cost_amount: return_amount.plus(local_freight_amount).plus(mazdoori_amount).plus(packing_amount),
  };
}

/** A transfer attached to a summary (old transfer freight / return). */
export interface TransferInput {
  /** Party the transfer is with; used when posting. */
  party_id?: number | string | null;
  freight: Num;
  return: Num;
}

export interface SummaryHeaderInput {
  driver_freight: Num; // old DrivFreight
  incentive_paid?: Num; // old Incentive
  incentive_received?: Num; // old IncentiveRec
  van_expense?: Num; // old VanExpense
  other_expense?: Num; // old OtherExpense
  other_income?: Num; // old OtherIncome
  /** Advance paid to the driver. Does NOT enter profit. Old DrivPayment */
  driver_payment?: Num;
}

export interface SummaryTotals {
  total_qty: Decimal; // old TQty
  sale_total: Decimal; // old ARSaleTotal
  cost_lines: Decimal;
  cost_total: Decimal; // old CostTotal
  customer_net: Decimal; // old Account
  profit: Decimal; // old PLoss
  lines: LineResult[];
}

export function computeSummary(
  header: SummaryHeaderInput,
  lines: SummaryLineInput[],
  transfers: TransferInput[] = [],
): SummaryTotals {
  const computed = lines.map(computeLine);

  const total_qty = sum(lines.map((l) => l.qty));
  const transferFreight = sum(transfers.map((t) => r2(t.freight)));
  const transferReturn = sum(transfers.map((t) => r2(t.return)));

  const sale_total = sum(computed.map((c) => c.line_total)).plus(transferFreight);
  const cost_lines = sum(computed.map((c) => c.cost_amount)).plus(transferReturn);
  const cost_total = cost_lines
    .plus(r2(d(header.incentive_paid)))
    .plus(r2(d(header.van_expense)))
    .plus(r2(d(header.other_expense)));

  const driver = r2(d(header.driver_freight));
  const customer_net = sale_total.minus(driver);
  const profit = sale_total
    .plus(r2(d(header.incentive_received)))
    .plus(r2(d(header.other_income)))
    .minus(driver)
    .minus(cost_total);

  return { total_qty, sale_total, cost_lines, cost_total, customer_net, profit, lines: computed };
}

export interface FinalizeCheck {
  ok: boolean;
  errors: string[];
}

/**
 * Checks before a summary may be finalized (spec 2.4).
 * Driver freight must be entered; 0 is allowed only with a reason.
 */
export function canFinalize(
  header: SummaryHeaderInput & { driver_freight_zero_reason?: string | null },
  lines: SummaryLineInput[],
): FinalizeCheck {
  const errors: string[] = [];
  if (lines.length === 0) errors.push("summary has no lines");
  if (header.driver_freight === null || header.driver_freight === undefined || header.driver_freight === "") {
    errors.push("driver freight is required");
  } else if (d(header.driver_freight).isZero() && !header.driver_freight_zero_reason?.trim()) {
    errors.push("driver freight is 0: a reason is required");
  } else if (d(header.driver_freight).isNegative()) {
    errors.push("driver freight cannot be negative");
  }
  for (const [i, l] of lines.entries()) {
    if (!d(l.qty).gt(0)) errors.push(`line ${i + 1}: quantity must be more than 0`);
    if (d(l.unit_price).isNegative()) errors.push(`line ${i + 1}: fare cannot be negative`);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * On-time incentive (old TempIncen) is not money until entered as incentive_paid.
 * Setting it to 0 sets incentive_paid to 0 (spec 2.3).
 */
export function applyOnTimeIncentive(onTime: Num, incentivePaid: Num): Decimal {
  return d(onTime).isZero() ? ZERO : d(incentivePaid);
}
