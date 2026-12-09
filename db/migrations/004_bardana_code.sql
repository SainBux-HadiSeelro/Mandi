-- The old chart of accounts uses 4040 for "آمد سمری پرافٹ/ نقصان" and 4050 for bardana profit.
-- Move the seeded bardana account to 4050 so the migration from Access maps both codes as they were.
UPDATE accounts SET code = '4050', name = 'باردانہ پرافٹ / Bardana income'
WHERE code = '4040' AND name LIKE 'باردانہ%' AND NOT EXISTS (SELECT 1 FROM ledger_entries le WHERE le.account_id = accounts.id);
