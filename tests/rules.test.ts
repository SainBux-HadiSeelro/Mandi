import { describe, expect, it } from "vitest";
import {
  AccountType,
  accountBalanceFromTotals,
  applyOnTimeIncentive,
  assertBalanced,
  buildExpense,
  buildPayment,
  buildReceipt,
  buildReversal,
  buildSummaryVoucher,
  canFinalize,
  computeLine,
  computeSummary,
  d,
  formatSummaryNo,
  formatVoucherNo,
  legacySummaryNo,
  netProfit,
  partyBalanceFromTotals,
  profitFromVoucher,
  runningBalance,
  SummaryAccountMap,
  SUMMARY_ACCOUNT_CODES,
  urduAmountInWords,
  urduNumberInWords,
  voucherTotals,
  ZERO,
} from "../src/lib/rules";

// In tests, account ids are the old account codes.
const A = SUMMARY_ACCOUNT_CODES as unknown as SummaryAccountMap;

const s = (v: { toFixed(n: number): string }) => v.toFixed(2);

describe("computeLine (2.2)", () => {
  it("net price = fare + wapsi + local freight + mazdoori + packing", () => {
    const r = computeLine({ supplier_id: 1, product_id: 1, qty: 10, unit_price: 300, return_rate: 12, local_freight: 0, mazdoori: 3, packing: 0 });
    expect(s(r.net_price)).toBe("315.00");
    expect(s(r.line_cost)).toBe("15.00");
    expect(s(r.line_total)).toBe("3150.00");
    expect(s(r.return_amount)).toBe("120.00");
    expect(s(r.mazdoori_amount)).toBe("30.00");
    expect(s(r.cost_amount)).toBe("150.00");
  });

  it("allows half quantities and keeps exact decimals", () => {
    const r = computeLine({ supplier_id: 1, product_id: 1, qty: "0.5", unit_price: "0.1", return_rate: "0.2" });
    expect(s(r.line_total)).toBe("0.15");
    expect(r.net_price.toString()).toBe("0.3"); // not 0.30000000000000004
  });

  it("rounds the line total half-up to 2 places", () => {
    const r = computeLine({ supplier_id: 1, product_id: 1, qty: "1.5", unit_price: "10.01" });
    expect(s(r.line_total)).toBe("15.02"); // 15.015 → 15.02
  });
});

describe("computeSummary (2.3)", () => {
  it("worked example, old summary 2715: sale 34,610, driver 34,610, cost 1,150 → profit −1,150", () => {
    const t = computeSummary(
      { driver_freight: 34610 },
      [{ supplier_id: 1, product_id: 1, qty: 100, unit_price: "334.60", return_rate: "11.50" }],
    );
    expect(s(t.sale_total)).toBe("34610.00");
    expect(s(t.cost_total)).toBe("1150.00");
    expect(s(t.customer_net)).toBe("0.00");
    expect(s(t.profit)).toBe("-1150.00");
  });

  it("uses every input in profit except the driver advance", () => {
    const header = {
      driver_freight: 20000,
      incentive_paid: 500,
      incentive_received: 300,
      van_expense: 200,
      other_expense: 100,
      other_income: 50,
      driver_payment: 99999, // must not enter profit
    };
    const lines = [
      { supplier_id: 1, product_id: 1, qty: 50, unit_price: 400, return_rate: 10 },
      { supplier_id: 2, product_id: 2, qty: 30, unit_price: 250, return_rate: 5, mazdoori: 2 },
    ];
    const transfers = [{ party_id: 9, freight: 1000, return: 40 }];
    const t = computeSummary(header, lines, transfers);
    // line totals: 50×410 = 20,500; 30×257 = 7,710; + transfer freight 1,000
    expect(s(t.total_qty)).toBe("80.00");
    expect(s(t.sale_total)).toBe("29210.00");
    // cost lines: 500 + 30×7=210 + 40 = 750; + 500 + 200 + 100
    expect(s(t.cost_lines)).toBe("750.00");
    expect(s(t.cost_total)).toBe("1550.00");
    expect(s(t.customer_net)).toBe("9210.00");
    // 29,210 + 300 + 50 − 20,000 − 1,550
    expect(s(t.profit)).toBe("8010.00");
  });

  it("profit equals billed fare − driver fare − wapsi − trip costs + incentive received + other income", () => {
    const lines = [{ supplier_id: 1, product_id: 1, qty: 10, unit_price: 100, return_rate: 5 }];
    const t = computeSummary({ driver_freight: 600, incentive_paid: 20, incentive_received: 10, van_expense: 30 }, lines);
    const fare = 10 * 100; // billed fare excluding wapsi (wapsi is billed and costed back out)
    expect(t.profit.toNumber()).toBe(fare - 600 - 20 - 30 + 10);
  });
});

describe("canFinalize (2.4)", () => {
  const line = { supplier_id: 1, product_id: 1, qty: 1, unit_price: 1 };
  it("needs driver freight", () => {
    expect(canFinalize({ driver_freight: "" }, [line]).ok).toBe(false);
  });
  it("allows 0 driver freight only with a reason", () => {
    expect(canFinalize({ driver_freight: 0 }, [line]).ok).toBe(false);
    expect(canFinalize({ driver_freight: 0, driver_freight_zero_reason: "own van" }, [line]).ok).toBe(true);
  });
  it("needs at least one line with quantity", () => {
    expect(canFinalize({ driver_freight: 10 }, []).ok).toBe(false);
    expect(canFinalize({ driver_freight: 10 }, [{ ...line, qty: 0 }]).ok).toBe(false);
  });
  it("on-time incentive 0 sets incentive paid to 0", () => {
    expect(applyOnTimeIncentive(0, 500).isZero()).toBe(true);
    expect(applyOnTimeIncentive(500, 300).toNumber()).toBe(300);
  });
});

describe("buildSummaryVoucher (2.5)", () => {
  const summary = {
    summary_no: "2027-0001",
    date: "2027-01-05",
    customer_id: 77,
    header: { driver_freight: 20000, incentive_paid: 500, incentive_received: 300, van_expense: 200, other_expense: 100, other_income: 50 },
    lines: [
      { supplier_id: 1, product_id: 1, qty: 50, unit_price: 400, return_rate: 10 },
      { supplier_id: 2, product_id: 2, qty: 30, unit_price: 250, return_rate: 5, mazdoori: 2 },
      { supplier_id: 1, product_id: 3, qty: 10, unit_price: 100, return_rate: 10 },
    ],
    transfers: [{ party_id: 9, freight: 1000, return: 40 }],
  };

  it("is balanced, numbered SUM-<summary_no>, and has no zero or negative lines", () => {
    const v = buildSummaryVoucher(summary, A);
    expect(v.ref).toBe("SUM-2027-0001");
    expect(() => assertBalanced(v)).not.toThrow();
    for (const l of v.lines) {
      expect(l.debit.isNegative() || l.credit.isNegative()).toBe(false);
      expect(l.debit.isZero() && l.credit.isZero()).toBe(false);
    }
  });

  it("profit read back from the voucher equals computeSummary profit", () => {
    const v = buildSummaryVoucher(summary, A);
    const t = computeSummary(summary.header, summary.lines, summary.transfers);
    expect(s(profitFromVoucher(v, A))).toBe(s(t.profit));
  });

  it("debits AR with the sale and credits 4000; credits AR with driver freight", () => {
    const v = buildSummaryVoucher(summary, A);
    const t = computeSummary(summary.header, summary.lines, summary.transfers);
    const dr = v.lines.find((l) => l.account_id === "1040" && !l.debit.isZero())!;
    expect(s(dr.debit)).toBe(s(t.sale_total));
    expect(dr.party_id).toBe(77);
    const cr4000 = v.lines.find((l) => l.account_id === "4000")!;
    expect(s(cr4000.credit)).toBe(s(t.sale_total));
    const drv = v.lines.find((l) => l.account_id === "4030")!;
    expect(s(drv.debit)).toBe("20000.00");
  });

  it("credits wapsi to each supplier in AP", () => {
    const v = buildSummaryVoucher(summary, A);
    const apWapsi = v.lines.filter((l) => l.account_id === "2000" && l.memo?.startsWith("Wapsi"));
    const bySupplier = Object.fromEntries(apWapsi.map((l) => [l.party_id, s(l.credit)]));
    expect(bySupplier).toEqual({ 1: "600.00", 2: "150.00" }); // 50×10 + 10×10; 30×5
    const maz = v.lines.find((l) => l.account_id === "2000" && l.memo?.startsWith("Mazdoori"))!;
    expect(maz.party_id).toBe(2);
    expect(s(maz.credit)).toBe("60.00");
  });

  it("matches the worked example: only AR/4000 and 4030/AR and wapsi", () => {
    const v = buildSummaryVoucher(
      { summary_no: "L22-2715", date: "2026-12-01", customer_id: 5, header: { driver_freight: 34610 }, lines: [{ supplier_id: 3, product_id: 1, qty: 100, unit_price: "334.60", return_rate: "11.50" }] },
      A,
    );
    expect(v.lines).toHaveLength(6);
    // Dr AR 34,610 + Dr 4030 34,610 + Dr 10060 1,150
    expect(s(voucherTotals(v).debit)).toBe("70370.00");
    expect(s(profitFromVoucher(v, A))).toBe("-1150.00");
  });

  it("a reversal swaps debit and credit and nets every account to zero", () => {
    const v = buildSummaryVoucher(summary, A);
    const rev = buildReversal(v, "2027-01-06");
    assertBalanced(rev);
    const net = new Map<string, ReturnType<typeof d>>();
    for (const l of [...v.lines, ...rev.lines]) {
      const k = `${l.account_id}|${l.party_id ?? ""}`;
      net.set(k, (net.get(k) ?? ZERO).plus(l.debit).minus(l.credit));
    }
    for (const x of net.values()) expect(x.isZero()).toBe(true);
  });
});

describe("assertBalanced", () => {
  it("rejects an unbalanced voucher", () => {
    expect(() =>
      assertBalanced({ lines: [
        { account_id: 1, debit: d(100), credit: ZERO },
        { account_id: 2, debit: ZERO, credit: d("99.99") },
      ] }),
    ).toThrow(/not balanced/);
  });
  it("rejects a line with both sides", () => {
    expect(() =>
      assertBalanced({ lines: [
        { account_id: 1, debit: d(1), credit: d(1) },
        { account_id: 2, debit: d(1), credit: d(1) },
      ] }),
    ).toThrow();
  });
});

describe("other vouchers (2.6)", () => {
  it("REC: Dr cash, Cr AR customer", () => {
    const v = buildReceipt({ date: "2027-01-05", amount: 5000, cashOrBank: "1004", ar: "1040", customer_id: 7 });
    expect(v.lines[0]).toMatchObject({ account_id: "1004" });
    expect(v.lines[1]).toMatchObject({ account_id: "1040", party_id: 7 });
  });
  it("PAY: Dr AP supplier, Cr cash", () => {
    const v = buildPayment({ date: "2027-01-05", amount: 5000, cashOrBank: "1004", ap: "2000", party_id: 3 });
    expect(v.lines[0]).toMatchObject({ account_id: "2000", party_id: 3 });
  });
  it("EXP: Dr expense account, Cr cash; 0 is refused", () => {
    const v = buildExpense({ date: "2027-01-05", amount: 1200, cashOrBank: "1004", expenseAccount: "6100" });
    expect(v.lines[0]).toMatchObject({ account_id: "6100" });
    expect(() => buildExpense({ date: "2027-01-05", amount: 0, cashOrBank: "1004", expenseAccount: "6100" })).toThrow();
  });
});

describe("balances (2.7, 2.8)", () => {
  it("signs by account type", () => {
    expect(accountBalanceFromTotals(AccountType.Asset, 100, 30).toNumber()).toBe(70);
    expect(accountBalanceFromTotals(AccountType.Revenue, 100, 30).toNumber()).toBe(-70);
    expect(accountBalanceFromTotals(AccountType.OtherExpense, 10, 0).toNumber()).toBe(10);
    expect(accountBalanceFromTotals(AccountType.Equity, 0, 10).toNumber()).toBe(10);
  });
  it("party balances: customer owes = Dr − Cr, supplier owed = Cr − Dr", () => {
    expect(partyBalanceFromTotals("customer", 500, 200).toNumber()).toBe(300);
    expect(partyBalanceFromTotals("supplier", 200, 500).toNumber()).toBe(300);
  });
  it("net profit = revenue (4,7) − COGS (5) − expenses (6,8)", () => {
    const p = netProfit([
      { type: AccountType.Revenue, debit: 0, credit: 1000 },
      { type: AccountType.OtherRevenue, debit: 0, credit: 50 },
      { type: AccountType.COGS, debit: 300, credit: 0 },
      { type: AccountType.Expense, debit: 100, credit: 0 },
      { type: AccountType.OtherExpense, debit: 20, credit: 0 },
      { type: AccountType.Asset, debit: 9999, credit: 0 },
    ]);
    expect(p.toNumber()).toBe(630);
  });
  it("running balance numbers lines when reading", () => {
    const r = runningBalance([{ debit: 100, credit: 0 }, { debit: 0, credit: 40 }], "customer", 10);
    expect(r.map((x) => [x.line_no, x.balance.toNumber()])).toEqual([[1, 110], [2, 70]]);
  });
});

describe("numbering (2.9)", () => {
  it("formats numbers", () => {
    expect(formatSummaryNo(2027, 1)).toBe("2027-0001");
    expect(formatVoucherNo("REC", 2027, 42)).toBe("REC-2027-0042");
    expect(legacySummaryNo("db2019", 15)).toBe("L19-15");
    expect(legacySummaryNo("db2022", 2715)).toBe("L22-2715");
  });
});

describe("urduAmountInWords", () => {
  it("says numbers in the lakh/crore system", () => {
    expect(urduNumberInWords(0)).toBe("صفر");
    expect(urduNumberInWords(99)).toBe("ننانوے");
    expect(urduNumberInWords(105)).toBe("ایک سو پانچ");
    expect(urduNumberInWords(125000)).toBe("ایک لاکھ پچیس ہزار");
    expect(urduNumberInWords(47300000)).toBe("چار کروڑ تہتر لاکھ");
    expect(urduNumberInWords(34610)).toBe("چونتیس ہزار چھ سو دس");
  });
  it("adds rupees, paisa and صرف", () => {
    expect(urduAmountInWords(1150)).toBe("ایک ہزار ایک سو پچاس روپے صرف");
    expect(urduAmountInWords("20.50")).toBe("بیس روپے اور پچاس پیسے صرف");
    expect(urduAmountInWords(-1150)).toBe("منفی ایک ہزار ایک سو پچاس روپے صرف");
  });
});
