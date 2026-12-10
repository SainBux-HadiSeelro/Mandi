# Mandi App

Replacement for the Haji Wajid Ali Goods MS Access app (freight and arhat). The spec is in [`spec/`](spec/00-README.md).

**Stack:** Next.js 16 (App Router, server actions) + PostgreSQL 14+, TypeScript. Business rules are pure
functions in `src/lib/rules` (spec 02 §2.11); the server always recomputes with them before saving.
Database rules from spec 03 §3.4 (balanced vouchers, AR/AP party required, period lock, posted rows
immutable, final summaries read-only) are enforced by triggers, not only by the app.

## Run it

```bash
npm install
cp .env.example .env          # set DATABASE_URL
npm run db:migrate            # creates tables, triggers, base chart of accounts
npm run db:create-admin -- admin 'a-strong-password' "Owner"
npm run build && npm start    # or: npm run dev
```

Open http://localhost:3000 and log in. Urdu (right-to-left) is the default; the switch in the top bar changes to English
and stays on the same screen.

**PDFs:** set `CHROME_PATH` to a Chrome/Chromium binary (e.g. `/usr/bin/google-chrome`) and bills and statements are
rendered to PDF on the server with the Nastaliq font embedded. Without it, the PDF button opens the print page and the
browser's *Print → Save as PDF* does the same job. WhatsApp links point to `APP_URL` (or the host the app is reached on),
so set `APP_URL` to the public address when the app is online.

Behind https, the session cookie is marked secure automatically (`x-forwarded-proto: https`), or set `COOKIE_SECURE=true`.

## Running on a Windows PC

The `npm run migrate`, `create-admin` and Access import scripts read `.env` from the project folder, so put
`DATABASE_URL` and `SESSION_SECRET` there once. After `npm run build`, double-click `start-mandi.bat`: it starts the
app on port 3000 in a minimised "Mandi" window and opens the login page. Shell scripts are checked out with LF line
endings (see `.gitattributes`), so they run under WSL or Git Bash. Exporting the old `.mdb` files needs `mdbtools`,
which runs inside WSL (Ubuntu).

## Backups

`scripts/backup.sh` (Linux) and `scripts/backup-windows.bat` (Windows) make a full `pg_dump` into `backups/` and keep
30 days; schedule one nightly (cron, or Windows Task Scheduler) and copy the folder off the PC. That file is the one
to restore from. Settings → *Backup (PDF)* gives a readable copy: record counts, trial balance, every customer and
supplier balance, and bardana with parties.

## Tests

```bash
npm test                                   # pure rule tests only
TEST_DATABASE_URL=postgres://... npm test  # + database tests (the database is wiped first)
```

## Layout

| Path | What |
| --- | --- |
| `db/migrations/*.sql` | Schema (spec 03), triggers (spec 03 §3.4), base data |
| `src/lib/rules` | Formulas, posting, balances, numbering, Urdu words (spec 02) |
| `src/lib/permissions.ts` | Role matrix (spec 02 §2.10) |
| `src/server/*` | Service functions: role check → validate → one transaction → audit log (spec 05 §5.1) |
| `src/app/(app)/*` | Screens (spec 04) |

## Moving the old Access data (spec 07)

Run this once, on an empty database, before anyone starts entering new data. Work on copies of the .mdb files and keep the CSVs out of git (`staging/` is ignored).

```bash
sudo apt install mdbtools
scripts/export-access.sh "copy of HAJIWAJIDDB 2019.mdb" staging/db2019
scripts/export-access.sh "copy of HAJIWAJIDDB 2021.mdb" staging/db2022
npm run db:migrate
DATABASE_URL=... npm run db:import-access -- staging/db2019 staging/db2022 --report staging/migration-report.md
```

Everything runs in one transaction. If any check in spec 07 §7.3 fails (counts, Σ PLoss, balanced vouchers, trial balance, party balances), nothing is saved and the report says which check failed. What the import does with the old data:

- Masters with the same name (after the Urdu letter clean-up) become one record; customers that are also suppliers become one party.
- Summaries keep their old id as `L19-<id>` / `L22-<id>`; the old PLoss is kept in `legacy_profit` and the report lists every summary whose recomputed profit differs.
- The old GL is not double-entry. A one-row ARJ/APJ entry is joined with its CB row; any remaining difference goes to account 9990 "Legacy clearing" for review.
- Summaries posted in an old batch are linked to that voucher. Unposted 2022 summaries are posted now (`legacy_ref = auto-2026`) unless you pass `--no-post-unposted`.

## Build status by phase (spec 08)

- [x] Phase 1: foundation (login, 4 roles, lockout, audit log, Urdu/English, masters, rates)
- [x] Phase 2: summaries and posting (entry form, finalize, reverse, finalize-by-date, dashboard)
- [x] Phase 3: bills and khata (waybill, Mandi/Zamindar copy, statements, receipts/payments, PDF, WhatsApp links)
- [x] Phase 4: migration from Access (see "Moving the old Access data" below)
- [x] Phase 5: accounts and extras (cash book, journal vouchers, trial balance, profit report, period lock, CSV backup, nightly pg_dump script)
- [x] Phase 6: challans (CHN voucher), transfers list, bardana (BRD voucher when billed), reports 6, 7, 9, 12–15
- [x] Review screens after the migration `/review`: move old 6450 rows to the right accounts (JV per date), merge near-duplicate parties/areas/products (pg_trgm), mark profit differences as checked
