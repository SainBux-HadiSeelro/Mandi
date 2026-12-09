# 6. Reports

All reports are A4 portrait unless noted, Urdu right-to-left, firm header from settings, page numbers, printed-by and printed-at in the footer. Amounts in words use an Urdu number-to-words function (old VBA `Urdu(n)`). The PDF engine must shape Urdu correctly (Nastaliq font embedded).

Several old reports were broken (SalesInvoice, CurrentStock, Customer\_Bills used empty or missing tables); they are redesigned from the working data.

Each report has one query function that feeds both the screen view and the PDF, so they never disagree.

| # | Report | Filters | Layout and columns | Old source |
| --- | --- | --- | --- | --- |
| 1 | Waybill (summary bill) | Summary | Header: summary no., date, area, customer, van, driver, arrival date/time/day part. Lines: product, supplier, qty, net price, total. Footer: sale total, driver freight, customer net, previous balance, new balance, on-time incentive note, total in Urdu words | PurchesWithDetails |
| 2 | Mandi copy | Supplier (or all), date range | Grouped by supplier: summary no., date, customer, area, product, qty, mazdoori. Subtotal qty per product per supplier | MandiCopy, MandiAccount |
| 3 | Zamindar copy | Supplier, date range | As Mandi copy, only lines with mazdoori > 0; product, total qty, mazdoori amount (Σ qty × mazdoori) | ZimindarCopy, MazdooriAccount1 |
| 4 | Customer statement (khata) | Party, date range | Opening balance; date, voucher no., description, debit, credit, running balance; closing balance; balance in words | SummaryOfAccount, qryCustomerLedger |
| 5 | Supplier statement | Party, date range | Same; balance = credit − debit | SummaryOfAccountAP |
| 6 | Receivables by region / area | As-of date, region | Grouped region → area: customer, phone, balance; subtotals; only regions with include-in-AR and balance > 0 | PrintAR, PrintARByArea, PrintARByRegion |
| 7 | Payables by area | As-of date | Area → supplier, balance | PrintAPByArea |
| 8 | Cash book (day) | Date | Opening cash; voucher no., party/account, description, received, paid; closing cash | QJournal, qryPrintJournal, qryCashCD |
| 9 | Summary register | Date range, area, customer, status | Summary no., date, area, customer, van, qty, sale total, driver freight, costs, profit; totals row | New (old had only screens) |
| 10 | Profit report | Date range, group by day / month / year | Freight margin (Σ summary profit) and net profit (revenue − expenses) side by side, with expenses broken down by account | Income (fixed) |
| 11 | Trial balance | As-of date | Account code, name, debit, credit; totals must match | TrialBalance |
| 12 | Challan sheet | Challan | Van, driver, summaries list (no., customer, area, qty, freight), totals, driver payment | Challans form |
| 13 | Rate list | Area | Product, rate, incentive | RateList |
| 14 | Unposted summaries | Date range | Drafts with age in days | Unposted\* |
| 15 | Labour, transport, bardana | Date range | Mazdoori by supplier; freight by van; bardana in/out by party | MazdooriAccount, TransportsReport, BardanaBills |

Build order: reports 1–5 first (bills and khata), then 6–11 (accounts), 12–15 as needed.

## Example queries

Party balance as of a date (customer):

```sql
SELECT COALESCE(SUM(le.debit - le.credit), 0) AS balance
FROM ledger_entries le
JOIN accounts a ON a.id = le.account_id
WHERE a.code = '1040' AND le.party_id = :party_id AND le.date <= :as_of;
```

Khata with running balance:

```sql
SELECT le.date, v.voucher_no, le.description, le.debit, le.credit,
       SUM(le.debit - le.credit) OVER (ORDER BY le.date, le.id) + :opening AS running_balance
FROM ledger_entries le
JOIN vouchers v ON v.id = le.voucher_id
JOIN accounts a ON a.id = le.account_id
WHERE a.code = '1040' AND le.party_id = :party_id
  AND le.date BETWEEN :from AND :to
ORDER BY le.date, le.id;
```

Freight margin by month:

```sql
SELECT date_trunc('month', date) AS month, COUNT(*) AS summaries,
       SUM(total_qty) AS qty, SUM(sale_total) AS sale, SUM(profit) AS profit
FROM summaries
WHERE status = 'final' AND date BETWEEN :from AND :to
GROUP BY 1 ORDER BY 1;
```

Trial balance:

```sql
SELECT a.code, a.name,
       GREATEST(SUM(le.debit - le.credit), 0)  AS debit,
       GREATEST(SUM(le.credit - le.debit), 0)  AS credit
FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
WHERE le.date <= :as_of
GROUP BY a.code, a.name
ORDER BY a.code;
```
