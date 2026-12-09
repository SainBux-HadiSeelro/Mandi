-- Base data for a fresh install: chart of accounts used by posting (spec 2.5, 2.6),
-- product categories, and the settings row. The migration from Access maps the
-- old chart onto these codes (spec 07) and adds the rest.

INSERT INTO accounts (code, name, type, report_group, is_control, is_cash) VALUES
  ('1004',  'نقد / Cash',                          1, 'Cash and bank', FALSE, TRUE),
  ('1010',  'بینک / Bank',                         1, 'Cash and bank', FALSE, TRUE),
  ('1040',  'وصولی کھاتہ / Accounts receivable',   1, 'Receivables',   TRUE,  FALSE),
  ('2000',  'ادائیگی کھاتہ / Accounts payable',     2, 'Payables',      TRUE,  FALSE),
  ('3000',  'سرمایہ / Owner capital',              3, 'Equity',        FALSE, FALSE),
  ('3010',  'ابتدائی بیلنس / Opening balance equity', 3, 'Equity',     FALSE, FALSE),
  ('4000',  'کرائے جمع / Freight billed',          4, 'Freight income', FALSE, FALSE),
  ('4005',  'انعام وصولی / Incentive received',    4, 'Freight income', FALSE, FALSE),
  ('4006',  'دیگر وصولی / Other income',           7, 'Other income',  FALSE, FALSE),
  ('4040',  'باردانہ آمدن / Bardana income',        7, 'Other income',  FALSE, FALSE),
  ('4030',  'ڈرائور کرائہ / Driver freight',        5, 'Freight cost',  FALSE, FALSE),
  ('4010',  'انعام ادایگی / Incentive paid',        5, 'Freight cost',  FALSE, FALSE),
  ('4020',  'ڈالہ خرچہ / Van expense',             5, 'Freight cost',  FALSE, FALSE),
  ('10000', 'مزدوری / Mazdoori',                   5, 'Freight cost',  FALSE, FALSE),
  ('10050', 'لوکل کرائے / Local freight',          5, 'Freight cost',  FALSE, FALSE),
  ('10060', 'واپسی / Wapsi (return)',              5, 'Freight cost',  FALSE, FALSE),
  ('10070', 'پیکنگ خرچہ / Packing',                5, 'Freight cost',  FALSE, FALSE),
  ('10080', 'دیگر خرچہ / Other expense',           8, 'Other expense', FALSE, FALSE),
  ('6100',  'دکان کرایہ / Shop rent',              6, 'Shop expense',  FALSE, FALSE),
  ('6110',  'تنخواہ / Salaries',                   6, 'Shop expense',  FALSE, FALSE),
  ('6120',  'بل / Utility bills',                  6, 'Shop expense',  FALSE, FALSE),
  ('6130',  'چائے پانی / Tea and refreshments',    6, 'Shop expense',  FALSE, FALSE),
  ('6200',  'گھر خرچ / Home expense (drawings)',    6, 'Home expense',  FALSE, FALSE),
  ('6450',  'دکان خرچ (پرانا) / Shop expense (old, review)', 6, 'Shop expense', FALSE, FALSE);

INSERT INTO categories (name) VALUES ('فروٹ'), ('سبزی');
INSERT INTO packings (name) VALUES ('کھلا / Open'), ('پیک ڈبہ / Packed box');

INSERT INTO settings (id, firm_name_ur, firm_name_en, ar_account_id, ap_account_id, cash_account_id, freight_account_id)
SELECT 1, 'حاجی واجد علی گڈز', 'Haji Wajid Ali Goods',
  (SELECT id FROM accounts WHERE code = '1040'),
  (SELECT id FROM accounts WHERE code = '2000'),
  (SELECT id FROM accounts WHERE code = '1004'),
  (SELECT id FROM accounts WHERE code = '4000');
