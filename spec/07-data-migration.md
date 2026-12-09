# 7. Data migration

Both Access data files go into one database. They hold different years and do not overlap. Both have the same tables and columns.

| Source | Tag | Period | Summaries | GL rows |
| --- | --- | --- | --- | --- |
| HAJIWAJIDDB 2021 - Copy.mdb | db2019 | 2018–2020 (mostly 2019) | 4,771 (1,467 posted) | Fully posted for 2019 |
| HAJIWAJIDDB 2021.mdb | db2022 | 2022-05-05 to 2026-12-04 | 2,700 (47 posted) | 2,760 |

## 7.1 Steps

1. Copy both files; never open the originals. Export each table to CSV:
   - Windows: a script using the 32-bit Access ODBC/ACE driver, read-only (Python `pyodbc`, C# `OleDb`, etc.).
   - Linux / Mac: `mdb-tables` and `mdb-export` from **mdbtools** (e.g. `mdb-export "HAJIWAJIDDB 2021.mdb" Summeries > summeries.csv`).
   - Keep Urdu text as UTF-8.
2. Load the CSVs unchanged into two staging areas (`staging_db2019`, `staging_db2022` schemas or table prefixes).
3. Transform each source in this order: regions, areas, categories, packings, products, accounts, parties, rates, summaries, lines, splits, transfers, challans, ledger.
4. Write `id_map(legacy_source, table_name, legacy_id, new_id)`; every foreign key goes through it.
5. Run the checks in 7.3; the script stops loudly on any mismatch.

## 7.2 Mapping rules

- **Masters across both files:** match areas, products and parties by name (trimmed, Urdu letters normalized, e.g. ی/ي, ک/ك, ہ/ه). Same name = one record. Write a review list of near-duplicates for a person to merge.
- **Customers + Suppliers → parties.** A name found in both becomes one party with both flags. Old `CustmType`, `Customer`, `Supplier` flags decide the type.
- **Chart of accounts:** use `Account-Sub Account` as the new code; fix duplicate codes (1020, 6200, 6400) by keeping the sub-code; drop the 2 blank rows. Old GL rows point to `Chart of Accounts.ID`, so map by ID, not code.
- **Summeries → summaries:** `SummaryID` → `summary_no` as `L19-<id>` or `L22-<id>`. Recompute totals with `computeSummary()`; keep the old `PLoss` in `legacy_profit`; log every summary where they differ (11 in the 2022–26 file).
- **Summary Details → summary\_lines; Summary Details Sub → summary\_line\_splits.** Drop the 3 orphan lines per file that have no summary, and list them.
- **Status:** old `Post = True` → final, linked to its old GL voucher. Old `Post = False` → final with a newly generated SUM voucher (this is the fix: all 2,653 unposted summaries from 2022–26 get posted). Mark these vouchers `legacy_ref = 'auto-2026'` so they can be found.
- **GL TRansactions → vouchers + ledger\_entries:** group rows by `GLID` into one voucher; `ARAPNo` → `party_id` for AR (old account ID 134) and AP (145); `Source` → description; `GLEntry` ARJ → REC, APJ → PAY, CB → EXP, BB/B → OB, batch rows → SUM or CHN. An old batch voucher (one GLID for many summaries) stays as one voucher linked to each summary.
- **Cash-book rows on 6450:** the 595 CB rows used 6450 دکان خرچ as the other side. Import unchanged, then show them on the review screen where the owner re-assigns each to the right account. Until then net profit for 2023–26 shows a warning.
- **2019 home-expense postings:** four 6200 accounts each have a single large credit (about 4.98M); import as-is and flag for review.
- **Users:** do not import passwords (plain text in Access). Create new users.
- **Not imported:** the empty tables listed in the schema file, Employees photo, ReportList.

## 7.3 Checks after migration

| Check | Expected |
| --- | --- |
| Summaries per source | 4,771 (db2019) and 2,700 (db2022) |
| Summary lines, db2022 | 26,097 minus 3 orphans |
| Splits, db2022 | 51,591 |
| Σ stored profit db2022 | 47,342,522 (old PLoss) |
| Σ stored profit db2019 | 8,098,290 |
| Every voucher | Σ debit = Σ credit |
| Customer and supplier balances | Equal the old `qryARTotals` / `qryAPTotals` per party, after adding the newly posted summaries |
| Trial balance | Debits = credits |

## 7.4 Go-live

1. Freeze entries in Access.
2. Run the full migration once more on fresh copies.
3. Run the checks.
4. Switch to the new app. Keep the old files as a read-only archive.
5. Run both apps in parallel for two weeks if possible and compare daily totals.
