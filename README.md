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

## Backups

`scripts/backup.sh` makes a full `pg_dump` and keeps 30 days; schedule it nightly and copy the folder off the PC.
Admins can also download a zip of CSVs from Settings.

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

## Build status by phase (spec 08)

- [x] Phase 1: foundation (login, 4 roles, lockout, audit log, Urdu/English, masters, rates)
- [x] Phase 2: summaries and posting (entry form, finalize, reverse, finalize-by-date, dashboard)
- [x] Phase 3: bills and khata (waybill, Mandi/Zamindar copy, statements, receipts/payments, PDF, WhatsApp links)
- [ ] Phase 4: migration from Access (needs the .mdb files)
- [x] Phase 5: accounts and extras (cash book, journal vouchers, trial balance, profit report, period lock, CSV backup, nightly pg_dump script)
- [ ] Later: challans, transfers screen, bardana, receivables/payables by area, rate list, unposted summaries report, migration review screens
