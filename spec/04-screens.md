# 4. Screens and fields

Every screen has Urdu (right-to-left, default) and English labels. Lists page on the server (50 rows), and keep search and filters in the address/state so a view can be reopened. Screens must work on a 360 px wide phone if the app is web or mobile.

The paths below (e.g. `/summaries`) are suggestions for a web app; in a desktop or mobile app they are simply screen names.

## 4.1 Login

Username, password. Lock for 15 minutes after 5 wrong tries. Language switch.

## 4.2 Dashboard `/dashboard`

- Cards: today's summaries (count, total qty, sale total); drafts not finalized (red when older than 2 days); cash in hand (account 1004); total receivable; total payable.
- Freight margin and net profit for this month and this season.
- Top 10 customers by balance owed, with a WhatsApp reminder button.

## 4.3 Summaries `/summaries`, `/summaries/new`, `/summaries/{id}`

**List.** Filters: date range, area, customer, status, van no. Columns: no., date, area, customer, van, qty, sale total, profit, status.

**Entry form**, top to bottom (replaces the old `Summeries` form):

| Field | Type | Rule |
| --- | --- | --- |
| Date | date | Default today |
| With summary | toggle | Default on (old Type\_ID 1) |
| To area | area picker | Locked once lines exist |
| Customer | party picker | Filtered to customers in that area |
| From city | text |  |
| Van no | text | Uppercased |
| Driver name, phone | text |  |
| Arrival date, time, day part | date, time, select (subah / dopahar / shaam / raat) | Arrival date defaults to date + 1; required before on-time incentive |
| Lines grid | see below | At least one line to finalize |
| Transfers grid | serial, from party, qty, freight, return | Optional |
| Driver freight | money | Required to finalize; 0 only with a reason |
| Driver payment (advance) | money | Not part of profit |
| On-time incentive | money | Printed only; 0 forces incentive paid to 0 |
| Incentive paid, incentive received | money |  |
| Van expense, other expense, other income | money |  |
| Comments | text |  |

**Lines grid** columns: product, supplier, qty, unit price, return (wapsi), local freight, mazdoori, packing, net price (read only), total (read only). Enter moves to the next cell; Enter on the last cell adds a row. Picking a product fills the defaults from the rate tables (see business rules 2.1). Each line can open a split panel to divide its qty among customers (bata no).

**Totals panel** (live preview; the server recomputes): total qty, sale total, cost, customer net ("credit to customer" when positive, "pay to" when negative), profit.

**Buttons:** Save draft, Finalize (Accountant/Admin), Print waybill, Mandi copy, Zamindar copy, WhatsApp. A final summary shows read-only, with a Reverse button for Admin.

Target: a trained user enters 30 lines with the keyboard only in under 2 minutes.

## 4.4 Challans `/challans`

- Header: date, van no, driver phone, remarks, driver payment, driver received, other expense, van mazdoori.
- Body: pick summaries of that date and van that are not already in a challan.
- Footer: number of summaries, total qty, total freight, challan profit = Σ summary profit + driver received − (van mazdoori + driver payment + other expense).
- Finalize posts a CHN voucher.

## 4.5 Transfers `/transfers`

Move quantity from one party/summary to another: serial, from party, to summary, qty, freight, return. Posts a TRF voucher on finalize.

## 4.6 Masters

| Screen | Fields |
| --- | --- |
| Parties `/parties` | Name, contact, customer/supplier flags, area, locality, address, city, phone, phone 2, mobile, WhatsApp, include in AR report, supplier defaults (local freight, mazdoori, return rate), opening balance (Admin, only before the first entry) |
| Products `/products` | Urdu name, English name, code, category, packing, direction (روانگی / آمد), muqadmi, active |
| Rates `/products/rates` | Tab 1: grid of area × product → rate, incentive. Tab 2: supplier × product → local freight, mazdoori |
| Areas and regions `/areas` | Region: name, include in AR, work day. Area: code, name, region |
| Accounts `/accounts` | Code, name, type, report group, parent, active. Control and cash flags Admin only |

A party, product or account that has entries can be deactivated but never deleted.

## 4.7 Khata (party ledger) `/ledger/{partyId}`

Party header with balance. Date range filter. Columns: line no., date, voucher no., description, debit, credit, running balance. Opening balance row first. Buttons: Receive payment, Make payment, PDF, WhatsApp statement.

## 4.8 Cash book `/cashbook`

One day at a time (old `QJournal`). Shows opening cash, every voucher touching cash or bank that day, closing cash. Quick-entry row: type (receipt from party / payment to party / expense), party or expense account, amount, description. Each row saves as its own REC, PAY or EXP voucher.

## 4.9 Vouchers `/vouchers`

List of all vouchers with type and date filters. JV entry form: date, narration, lines (account, party when control account, debit, credit, description). Save is disabled until debit = credit.

## 4.10 Review screens (after migration)

- **Old cash-book entries on 6450:** list of the 595 old rows; the owner picks the right account for each (cash, salary, home expense, party).
- **Near-duplicate masters:** areas, products and parties with near-identical names from the two Access files, with a Merge button.
- **Summaries whose stored profit differs** from the recomputed value.

## 4.11 Reports `/reports/{report}`

One screen per report with its filters and three buttons: View, PDF, WhatsApp. List in `06-reports.md`.

## 4.12 Settings `/settings`

Firm name and address (Urdu and English), bill header and footer, logo, default accounts (AR, AP, cash, freight income), users and roles, period lock date, backup download (CSV zip of all tables).
