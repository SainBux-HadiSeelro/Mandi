# 2. Business rules

Keep all of these as pure functions (no database or UI inside) with unit tests. The screen may show a live preview, but the server always recomputes before saving.

## 2.1 Summary line defaults

When a product is picked on a summary line:

- `unit_price` and `incentive` come from `product_prices` for (product, the summary's destination area). Old: `Prices.Rate`, `Prices.Incentive`.
- `return_rate` (wapsi) comes from the supplier (old `Suppliers.Return`).
- `local_freight` and `mazdoori` come from `supplier_product_rates` for (supplier, product). Old: `SupplierPrices`.
- Every default can be overwritten on the line.

## 2.2 Line formulas

```
net_price  = unit_price + return_rate + local_freight + mazdoori + packing     (old NetPrice)
line_cost  = return_rate + local_freight + mazdoori + packing                  (old COGS)
line_total = qty × net_price
```

So the customer is billed the fare **plus** the wapsi and other per-unit charges, and those charges come back out as cost. In the 2022–26 data, `NetPrice = UnitPrice + Return + LocFreight + Mazdoori + Packing` holds on all 26,097 lines. Local freight and packing are always 0 and mazdoori almost always 0, so in practice cost is the wapsi.

## 2.3 Summary totals and profit

```
total_qty    = Σ line.qty                                                     (old TQty)
sale_total   = Σ line_total + Σ transfer.freight                              (old ARSaleTotal)
cost_lines   = Σ (qty × line_cost) + Σ transfer.return
cost_total   = cost_lines + incentive_paid + van_expense + other_expense      (old CostTotal)
customer_net = sale_total − driver_freight                                    (old Account)
profit       = sale_total + incentive_received + other_income
               − driver_freight − cost_total                                  (old PLoss)
```

In plain words: **profit = billed fare − driver fare − wapsi − trip costs (incentive paid, van expense, other expense) + incentive received + other income.**

Checked against the 2022–26 data (2,700 summaries) on 9 Dec 2026:

| Check | Summaries that match |
| --- | --- |
| `ARSaleTotal = Σ qty × NetPrice + Σ transfer freight` | 2,689 |
| `CostTotal = Σ qty × Return + Σ transfer return + Incentive + VanExpense + OtherExpense` | 2,696 |
| `Account = ARSaleTotal − DrivFreight` | 2,695 |
| `PLoss = ARSaleTotal + IncentiveRec + OtherIncome − DrivFreight − CostTotal` | 2,695 |

Old column names behind the inputs: `DrivFreight` (driver freight), `Incentive` (incentive paid), `IncentiveRec` (incentive received), `VanExpense`, `OtherExpense`, `OtherIncome`, `DrivPayment` (advance paid to driver; it does **not** enter profit).

Worked example (old summary 2715): sale 34,610, driver freight 34,610, cost 1,150 → profit −1,150.

**On-time incentive** (old `TempIncen`) is the bonus promised to the driver if the van arrives by `arrival_date` + `arrival_time` + `day_part`. It is printed on the waybill and is **not** money until the user enters it as `incentive_paid`. Setting it to 0 sets `incentive_paid` to 0.

## 2.4 Summary life cycle

```
draft → final (posted) → reversed (back to draft)
```

- **Draft:** fully editable. Not in ledgers or reports, except the "Unposted summaries" report.
- **Final:** one action by Accountant or Admin. Writes the voucher in 2.5 in the same database transaction, then locks the summary.
- **Edit after final:** Admin reverses it (a mirror voucher with debit and credit swapped, linked by `reverses_id`), which returns it to draft. The original voucher stays.
- A "finalize all drafts for a date" action replaces the old batch posting, but each summary still gets its own voucher.
- The dashboard shows a red count of drafts older than 2 days.
- Driver freight must be entered before finalizing (0 only with a reason).

## 2.5 Posting a summary (voucher type SUM)

One voucher per summary, number `SUM-<summary_no>`. Account codes are from the old chart of accounts.

| Line | Debit | Credit | Amount |
| --- | --- | --- | --- |
| Freight billed to the customer | 1040 AR (customer) | 4000 کرائے جمع | sale\_total |
| Driver freight | 4030 ڈرائور کرائہ | 1040 AR (customer) | driver\_freight |
| Return to supplier (wapsi) | 10060 واپسی | 2000 AP (supplier) | Σ qty × return\_rate, per supplier |
| Local freight | 10050 لوکل کرائے | 2000 AP (supplier) | Σ qty × local\_freight |
| Mazdoori | 10000 Mazdoori | 2000 AP (supplier) | Σ qty × mazdoori |
| Packing | 10070 پیکنگ خرچہ | 2000 AP (supplier) | Σ qty × packing |
| Incentive paid | 4010 انعام ادایگی | 1040 AR (customer) | incentive\_paid |
| Van expense | 4020 ڈالہ خرچہ | 1040 AR (customer) | van\_expense |
| Other expense | 10080 دیگر خرچہ | 1040 AR (customer) | other\_expense |
| Incentive received | 1004 Cash | 4005 انعام وصولی | incentive\_received |
| Other income | 1004 Cash | 4006 دیگر وصولی | other\_income |

This matches the old batch postings found in the GL: AR debited with the net amount on the waybill, incentive and van expense credited back to the customer, returns credited to each supplier. Zero lines are skipped. The voucher must balance (Σ debit = Σ credit) or the whole save is rolled back.

Check: revenue accounts minus the cost accounts above equals `profit` for that summary. Unit-test this for every migrated summary.

## 2.6 Other vouchers

| Type | Use | Lines |
| --- | --- | --- |
| REC | Cash or bank received from a customer | Dr Cash/Bank, Cr AR (customer) |
| PAY | Paid to a supplier or driver | Dr AP (supplier), Cr Cash/Bank |
| EXP | Shop expense (rent, salary, bills, home) | Dr the expense account, Cr Cash/Bank |
| JV | Any other balanced journal | Free lines; Admin and Accountant only |
| OB | Opening balances on migration | Dr/Cr each account; other side 3010 Opening Balance Equity |
| CHN | Challan driver payment and van mazdoori | Dr 4030 or 10000, Cr Cash |
| TRF | Transfer between parties | Cr 4000 freight, Dr 10060 returns, Dr AR (to party), Cr AR (from party) |
| BRD | Bardana (crates/sacks) charges, if billed | Dr AR (party), Cr bardana income |

The old app used 6450 دکان خرچ as the other side of every cash-book entry (595 rows). In the new app the cash book always uses 1004 Cash (or a bank account) as the other side, and the user picks the real expense or party account.

## 2.7 Balances

- Customer balance = Σ(debit − credit) on AR for that party. Positive = the customer owes.
- Supplier balance = Σ(credit − debit) on AP for that party. Positive = the mandi owes.
- Account balance by type: Asset, COGS, Expense, Other expense = debit − credit; Liability, Equity, Revenue, Other revenue = credit − debit (old `QBalance`).
- Balances are never stored; compute them from `ledger_entries` with an index on (account\_id, party\_id, date). Add a cached/materialized view only if reports get slow.
- Ledger line numbers per party (old `Company Code`) are computed when reading, not stored.

## 2.8 Net profit (accounts view)

```
net_profit = Σ revenue (types 4, 7) − Σ COGS (5) − Σ expenses (6, 8)
```

For a date range, from posted vouchers only. Show freight margin (= Σ summary profit) and net profit side by side.

## 2.9 Numbering

- Summary number: sequential per season year (e.g. `2027-0001`), separate from the database id. Migrated summaries keep the old `SummaryID` as `L19-<id>` or `L22-<id>`.
- Voucher number: `<type>-<yyyy>-<seq>`, from a database sequence per type per year, taken inside the posting transaction. The old `ddmmyy-NN` GLID is kept in `legacy_ref`.
- Challan number: sequential per year.

## 2.10 Roles and permissions

Checked on the server for every write and read; the UI only hides buttons.

| Permission | Admin | Accountant | Data entry | Viewer |
| --- | --- | --- | --- | --- |
| Masters (parties, products, areas, rates) | Edit | Edit | Add only | View |
| Summaries, challans, transfers: draft | Yes | Yes | Yes | No |
| Finalize (post) a summary | Yes | Yes | No | No |
| Reverse a posted summary or voucher | Yes | No | No | No |
| Receipts, payments, cash book, journal | Yes | Yes | No | No |
| Chart of accounts, opening balances | Yes | No | No | No |
| Reports and PDF / WhatsApp | All | All | Bills only | All |
| Users, settings, backup | Yes | No | No | No |

- Login by username and password. Passwords are hashed (bcrypt/argon2); the old plain-text passwords are not migrated.
- Session lasts 12 hours; lock the account for 15 minutes after 5 wrong tries.
- `audit_log` records who created, finalized, reversed or edited any record, with before and after values (JSON).
- **Period lock:** Admin can lock all entries up to a date (e.g. after the season closes); nothing on or before it can be changed.
- A party, product or account that has entries can be deactivated but never deleted.

## 2.11 Function list (any language)

```
computeLine(line)                         -> { net_price, line_cost, line_total }
computeSummary(header, lines, transfers)  -> { total_qty, sale_total, cost_total, customer_net, profit }
buildSummaryVoucher(summary, lines, accountMap) -> voucher draft (balanced, zero lines dropped)
assertBalanced(voucher)                   -> error if Σ debit ≠ Σ credit
partyBalance(party_id, kind, as_of?)      -> decimal   (kind = customer | supplier)
accountBalance(account_id, from?, to?)    -> decimal
nextNumber(type, year)                    -> string    (from a database sequence)
urduAmountInWords(n)                      -> string    (old VBA Urdu(n))
```
