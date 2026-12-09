# 1. Overview and problems in the old app

## Scope

The new app replaces three MS Access files:

- `HAJIWAJIDFE 2021farnt.mdb`: the front end (forms, reports, VBA).
- `HAJIWAJIDDB 2021.mdb`: data for May 2022 to December 2026.
- `HAJIWAJIDDB 2021 - Copy.mdb`: data for 2019 (a few rows from 2018 and 2020). Despite the name it is different data, not a copy.

The business: loads of fruit and vegetables (crates, sacks, cartons) go out by van from the mandi to customers in other areas. Each van load is a **summary** (old `Summeries`): per product and supplier, a quantity and a per-unit fare. The customer is billed the fare, the driver is paid the driver fare, and the difference (minus returns to suppliers and trip costs) is the profit.

Two faults are fixed by design:

- **Every summary posts to the ledger.** The old app posted only 47 of 2,700 summaries (2022–26), so its Income report was wrong. In the new app, finalizing a summary always writes a balanced voucher in the same database transaction.
- **Every expense goes to its own expense account.** The old app pushed shop expenses and cash through one account (6450 دکان خرچ), so net profit could not be read. In the new app cash is an asset account and each expense head is its own account.

## Conventions

- **Money:** exact decimal, 14 digits with 2 decimals (`DECIMAL(14,2)` / `NUMERIC(14,2)`). In code use a decimal type, never floating point.
- **Quantities:** `DECIMAL(12,2)` (a half crate or sack is possible).
- **Dates:** a plain date for business dates; timestamp with time zone for audit columns. Business time zone: Asia/Karachi.
- **Audit columns on every table:** `id`, `created_at`, `created_by`, `updated_at`.
- **Nothing posted is deleted.** A posted record is reversed by a mirror entry.
- **Old IDs kept:** every migrated table has `legacy_source` (`db2019` or `db2022`) and `legacy_id`.
- **Languages:** Urdu (default, right-to-left) and English labels on every screen and report.

## Problems in the old app and their fixes

Found in the two Access files during a read-only review on 6 December 2026, rechecked on 9 December 2026.

| # | Problem | Evidence | Fix in the new app |
| --- | --- | --- | --- |
| 1 | Summaries are not posted to the ledger | Only 47 of 2,700 summaries (2022–26) posted; no batch posting after 1 Oct 2022 | Finalize posts each summary in the same transaction; dashboard flags drafts older than 2 days |
| 2 | Income report and trial balance give wrong numbers | Income report gives −21 lakh for 2022–26 while summaries show +4.73 crore profit | Reports read only from balanced vouchers that every summary creates |
| 3 | Shop expenses not tracked; cash mixed with expense | All 595 cash-book rows use 6450 دکان خرچ as the other side; it holds both money in and out | Cash is its own asset account; every expense goes to a named expense account |
| 4 | Ledger can be unbalanced | GL table has no primary key; a voucher is just rows sharing a GLID, with no balance check | Voucher header + lines; the database rejects an unbalanced voucher |
| 5 | Data split across files | 2019 in "HAJIWAJIDDB 2021 - Copy.mdb", 2022–26 in the main file | One database for all years |
| 6 | Manual backups, risk of loss | Several .mdb copies side by side; one PC holds everything | Automatic daily backups plus a downloadable backup |
| 7 | Runs only on one Windows PC with MS Access | Needs Access / 32-bit ACE driver; no phone or remote use | Runs on any phone or computer (if built as a web or mobile app) |
| 8 | Weak security | 2 users, passwords stored in plain text, no roles | Hashed passwords, 4 roles, audit log |
| 9 | Broken reports | SalesInvoice, CurrentStock, Customer\_Bills, QAccReport use tables or columns that no longer exist | Reports rebuilt from live tables, each tested |
| 10 | Stored totals can drift from the lines | In the 2022–26 file, 11 summaries have a stored PLoss that does not match the value recomputed from their lines; 5 do not even match their own stored totals (old bugs, e.g. incentive received counted twice) | Totals recomputed on the server on every save |
| 11 | Missing data on some summaries | 214 summaries in 2022–26 have driver freight 0, which inflates profit | Driver freight required before finalizing (0 allowed only with a reason) |
| 12 | Messy chart of accounts | Duplicate codes (1020, 6200, 6400), 2 blank accounts, personal names as account names | Unique codes; staff and home expense as parties or sub-accounts |
| 13 | Orphan and unused records | 3 summary lines without a summary in each file; 15 empty tables; Bank, Cheque, Bardana never used | Foreign keys on every link; only the tables that are needed |
| 14 | No commission recorded | Commission account 6451 has no entries in the 2022–26 file | Optional commission per crate or percent on summary lines (if the business wants it) |
| 15 | Old IDs have gaps and never restart | SummaryID 1–2715 for 2,700 rows | Summary and voucher numbers per year, from sequences |
