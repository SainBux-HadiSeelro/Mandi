# 5. Operations and API

Framework-neutral list of what the backend must do. In a web app these are API endpoints or server actions; in a desktop app they are service methods. Names are suggestions.

## 5.1 Rules for every write

1. Check the logged-in user and role (see business rules 2.10). Never rely on the UI hiding a button.
2. Validate input (types, required fields, positive amounts).
3. Run inside one database transaction.
4. Write an `audit_log` row (before and after values).
5. Return either `{ ok: true, data }` or `{ ok: false, error, fieldErrors }`.

## 5.2 Write operations

| Operation | Role | What it does |
| --- | --- | --- |
| `saveSummaryDraft(input)` | Data entry+ | Insert/update header; replace lines, splits and transfers; recompute totals with `computeSummary()` |
| `finalizeSummary(id)` | Accountant+ | Recompute; check driver freight; `buildSummaryVoucher()`; insert voucher + ledger entries; set status final; lock |
| `finalizeSummariesForDate(date)` | Accountant+ | Run `finalizeSummary` for every draft of that date; return success or error per summary |
| `reverseSummary(id, reason)` | Admin | Insert mirror voucher; set status back to draft |
| `getLineDefaults(areaId, productId, supplierId)` | Data entry+ | Returns unit price, incentive, return, local freight, mazdoori |
| `saveChallan`, `finalizeChallan`, `reverseChallan` | As summaries | Challan with linked summaries; CHN voucher |
| `saveTransfer`, `finalizeTransfer` | Data entry+ / Accountant+ | Transfer row; TRF voucher |
| `upsertParty`, `upsertProduct`, `upsertArea`, `upsertRegion`, `upsertRates` | See roles | Masters |
| `upsertAccount`, `setOpeningBalances` | Admin | Chart of accounts and OB voucher |
| `createReceipt`, `createPayment`, `createExpense` | Accountant+ | REC, PAY, EXP vouchers |
| `createJournal(lines)` | Accountant+ | JV; rejected if unbalanced |
| `reverseVoucher(id, reason)` | Admin | Mirror voucher |
| `reassignLegacyCashEntry(id, accountId, partyId?)` | Admin | Review screen for old 6450 rows (JV that moves the amount) |
| `mergeParties(keepId, mergeId)` (same for products, areas) | Admin | Repoint every reference, deactivate the merged record |
| `createUser`, `updateUser`, `resetPassword` | Admin | Users |
| `updateSettings`, `setPeriodLock(date)` | Admin | Settings |

## 5.3 Read endpoints (login required)

| Endpoint | Returns |
| --- | --- |
| `GET /api/reports/{report}?filters` | Report data as JSON (same query feeds screen and PDF) |
| `GET /api/pdf/{report}?filters` | PDF for any report or bill |
| `GET /api/share/{token}` | Public PDF by a signed link that expires after 7 days; used in WhatsApp messages, no login needed by the receiver |
| `GET /api/export/backup` | Zip of one CSV per table (Admin) |
| `GET /api/lookup/parties?q=&type=` | Picker search |
| `GET /api/lookup/products?q=` | Picker search |
| `GET /api/ledger/{partyId}?from=&to=` | Khata rows with running balance |

## 5.4 WhatsApp sharing

Build `https://wa.me/<party whatsapp>?text=<encoded message + share link>`. The message is a short Urdu line with summary no., date, amount and the PDF link. The WhatsApp Business Cloud API can replace this later without changing the screens.

## 5.5 Posting pseudocode

```
function finalizeSummary(id, user):
  require user.role in (admin, accountant)
  begin transaction
    s = load summary with lines, splits, transfers  FOR UPDATE
    require s.status == 'draft'
    require s.lines not empty
    require s.driver_freight > 0 or s.driver_freight_zero_reason not empty
    require s.date > settings.locked_until
    totals = computeSummary(s, s.lines, s.transfers)
    save totals on s
    v = buildSummaryVoucher(s, s.lines, accountMap)     # rows from business rules 2.5
    assertBalanced(v)
    v.voucher_no = 'SUM-' + s.summary_no
    insert v and its ledger entries
    s.status = 'final'; s.voucher_id = v.id
    write audit_log
  commit
```

## 5.6 Backups

- Nightly full database dump kept for 30 days, stored off the machine.
- Admin can download a zip of CSVs at any time.
- Test: the backup restores into an empty database and the trial balance matches.
