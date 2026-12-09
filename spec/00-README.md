# Mandi App Spec: How to use these files

This folder is the technical spec for rebuilding the Haji Wajid Ali Goods mandi (freight and arhat) app, which today runs on MS Access. It is written to be **stack-neutral**: any language, framework and database can be used. Where an example is needed it uses plain SQL (PostgreSQL dialect) and pseudocode.

## Files

| File | What it covers | Read it when |
| --- | --- | --- |
| `01-overview-and-problems.md` | Scope, conventions, the 15 problems in the old app and how the new app fixes them | First |
| `02-business-rules.md` | Line and summary formulas, profit, posting to the ledger, vouchers, balances, numbering, roles | Before writing any logic |
| `03-database-schema.md` | Every table with columns, types and the original Access column names; SQL DDL; database checks | Before creating the database |
| `04-screens.md` | Every screen with its fields and behaviour | Building the UI |
| `05-operations-and-api.md` | The list of write operations and read endpoints, with roles | Building the backend |
| `06-reports.md` | The 15 reports with filters, columns and old Access source | Building reports and PDFs |
| `07-data-migration.md` | Moving both Access files into the new database, mapping rules and checks | Before go-live |
| `08-acceptance-and-open-questions.md` | Phase-by-phase acceptance checks and open questions | Planning and testing |

`mandi-app-spec-complete.md` (next to this folder) is the same content in one file.

## Suggested build order

1. Database schema and masters (parties, products, areas, rates, accounts).
2. Summaries with the profit formula, then posting to the ledger.
3. Waybill, Mandi copy, Zamindar copy and party statements.
4. Data migration from Access.
5. Cash book, trial balance, profit report, bardana, backup.

## Picking a stack

Anything that gives you these will work:

- A relational database with transactions, foreign keys and exact decimals (PostgreSQL, MySQL 8, SQL Server, SQLite for a single PC).
- Server-side validation and a server-side recompute of totals (never trust the screen's numbers).
- Urdu right-to-left UI and PDF output with an Urdu font (Noto Nastaliq Urdu or Jameel Noori Nastaleeq).
- Password hashing (bcrypt or argon2) and role checks on the server.

Examples: Next.js or Laravel or Django or ASP.NET with PostgreSQL for a web app; Flutter or React Native with a backend for a phone app; a desktop app (C#/WinForms, Electron) with SQLite or PostgreSQL if it must stay on one PC.

The original spec (written for Next.js + Drizzle) is the Claude Doc "Mandi App – Technical Spec (Next.js)". The rules here are the same; only the stack-specific parts are made generic.
