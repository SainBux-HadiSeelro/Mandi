# 8. Acceptance checks and open questions

Each phase is done when every box is ticked and its automated tests pass.

## Phase 1: Foundation

- [ ] Login works for the four roles; a viewer is refused on every write, tested.
- [ ] Urdu is the default language, fully right-to-left; switching to English keeps the current screen.
- [ ] Parties, products, areas, regions, rates and accounts can be added and edited (on a 360 px phone, if web/mobile).
- [ ] A party or product with entries cannot be deleted, only deactivated.

## Phase 2: Summaries and posting

- [ ] `computeSummary()` gives profit −1,150 for the old summary 2715 inputs, and matches stored `PLoss` for every 2022–26 summary except the 11 logged ones.
- [ ] Picking a product fills rate, incentive, return, local freight and mazdoori from the rate tables.
- [ ] Finalizing a summary writes exactly one balanced SUM voucher; its revenue minus cost lines equals the summary's profit.
- [ ] An unbalanced voucher is rejected by the database, not only by the app (test inserts one directly).
- [ ] A final summary cannot be edited; reverse creates a mirror voucher and the customer's balance returns to its earlier value.
- [ ] Finalize is refused when driver freight is 0 and no reason is given.
- [ ] A trained user enters 30 lines with the keyboard only in under 2 minutes.

## Phase 3: Bills and khata

- [ ] Waybill, Mandi copy, Zamindar copy, customer and supplier statements render as PDF with correct Urdu shaping and amounts in Urdu words.
- [ ] WhatsApp button opens a chat with the party's number and a working link; the link expires after 7 days.
- [ ] Receipt and payment update the party balance immediately; the statement's closing balance equals the balance on the khata screen.

## Phase 4: Migration

- [ ] Every check in the migration table passes for both files.
- [ ] 10 customers and 10 suppliers picked by the owner show the same balance as the old Access ledger (before the newly posted summaries).
- [ ] Two weeks of parallel running: daily totals in both apps match.

## Phase 5: Accounts and extras

- [ ] Cash-book closing balance for any day equals the opening of the next day.
- [ ] Trial balance debits equal credits for any date.
- [ ] Profit report shows freight margin and net profit; expenses broken down by account, with no use of 6450 as a cash account.
- [ ] Period lock blocks changes on or before the locked date.
- [ ] Nightly backup runs, and the backup restores into an empty database.

## Unit tests to write first

| Function | Test |
| --- | --- |
| `computeLine` | net price = unit + return + local freight + mazdoori + packing |
| `computeSummary` | Old summary 2715: sale 34,610, driver freight 34,610, cost 1,150 → profit −1,150 |
| `computeSummary` | Incentive received and other income are added; van expense, other expense and incentive paid are subtracted once |
| `buildSummaryVoucher` | Balanced; zero lines dropped; revenue − cost = profit |
| `partyBalance` | Receipt reduces customer balance; payment reduces supplier balance |
| `urduAmountInWords` | 1,150 / 34,610 / 1,00,000 / 4,73,00,000 |

## Open questions

- **Exact old posting code.** The summary and challan batch-posting VBA is not in the current front end; the posting table was rebuilt from GL rows. It is probably in `HAJIWAJIDFE 2021farnt_Backup.mdb` and can be read to confirm.
- **Commission.** No commission is recorded anywhere (account 6451 has no entries in the 2022–26 file). Should the new app charge commission per crate or percent, or is the business freight-only?
- **Customer per line.** Old summaries have one customer in the header and optional per-customer splits. Confirm this is still how loads are sold.
- **On-time incentive.** Confirm it is a promise printed on the waybill, and only `incentive_paid` is real money.
- **Cash-book clean-up.** Who will re-assign the 595 old cash-book entries from 6450 to real accounts, or should they stay under one "old expenses" account?
- **Offline entry.** Is internet reliable at the mandi? If not, add offline drafts (PWA or local storage) that sync later.
