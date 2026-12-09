# 3. Database schema

About 25 tables in one relational database. The SQL below is PostgreSQL; for MySQL use `AUTO_INCREMENT` instead of `GENERATED ... AS IDENTITY` and `DECIMAL` instead of `NUMERIC`; for SQL Server use `IDENTITY(1,1)` and `DATETIME2`; for SQLite use `INTEGER PRIMARY KEY` and store money as integer paisa or text.

Every table also has the audit columns below, left out of each `CREATE TABLE` for brevity:

```sql
created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
created_by    INT REFERENCES users(id),
legacy_source VARCHAR(8),     -- 'db2019' | 'db2022', only on migrated tables
legacy_id     INT             -- the old Access ID
```

## 3.1 Table map (new table ← Access source)

| New table | Access source | Notes |
| --- | --- | --- |
| regions | Regions | RegionName, SelectAR, WorkDay |
| areas | Areas | AreaCode, Areaname, RegionID |
| localities | Locality | Supplier locality |
| categories | Categories | 2 rows: فروٹ, سبزی |
| packings | Product Description | Open, packed box |
| products | Products | ProductUName, Code, CategoryID, DescrID, TypeID (روانگی / آمد), Muqadmi |
| product\_prices | Prices | Rate and Incentive per (area, product) |
| supplier\_product\_rates | SupplierPrices | LocalFreight and Mazdoori per (supplier, product) |
| parties | Customers + Suppliers | One table with `is_customer` / `is_supplier`; suppliers keep default LocFreight, Mazdoori, Return |
| accounts | Chart of Accounts + Types + GL Report Groups | Code made unique; blank rows dropped |
| summaries | Summeries | Header and stored totals |
| summary\_lines | Summary Details | Per product and supplier |
| summary\_line\_splits | Summary Details Sub | Quantity per customer (bata) |
| transfers | Transfers | Quantity moved from another summary/party |
| challans | Challans | Van trip covering many summaries |
| challan\_summaries | ChallanDetails | Link table; totals computed |
| bardana\_items, bardana\_moves, bardana\_move\_lines | BardanaItems, BardanaTrans, BardanaTransDetails | Crates and sacks lent and returned |
| vouchers, ledger\_entries | GL TRansactions | Header + lines; every voucher balances |
| bank\_accounts, cheque\_books, cheques | Cheque\_Books, Cheques | New use; no data to migrate |
| users, sessions, audit\_log | Users, Employees | Passwords reset, never migrated |
| settings | Preferences | Firm name, bill header/footer, default accounts |

Dropped (never used): SummeriesRecvd, SummeriesRecvd2, Summeary DetailsRecvd, Summary DetailsRecvd Sub, TotalProducts, WirhoutSummary, WithoutSummaryDetails(Sub), GL TRansactions-1, Bank Transactions(Sub), ReportList, First Time.

## 3.2 SQL DDL (core tables)

```sql
-- Users and roles
CREATE TABLE users (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      VARCHAR(50) NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(12) NOT NULL DEFAULT 'data_entry'
                CHECK (role IN ('admin','accountant','data_entry','viewer')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INT REFERENCES users(id),
  action      VARCHAR(20) NOT NULL,          -- create | update | finalize | reverse | delete | login
  table_name  VARCHAR(40) NOT NULL,
  record_id   INT,
  before_json JSONB,
  after_json  JSONB,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Places
CREATE TABLE regions (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL,                  -- RegionName
  include_in_ar BOOLEAN NOT NULL DEFAULT TRUE, -- SelectAR
  work_day    TEXT                            -- WorkDay
);

CREATE TABLE areas (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      VARCHAR(5) UNIQUE,                -- AreaCode
  name      TEXT NOT NULL,                    -- Areaname
  region_id INT REFERENCES regions(id)        -- RegionID
);

CREATE TABLE localities (
  id   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL
);

-- Products
CREATE TABLE categories (
  id   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(25) NOT NULL UNIQUE             -- فروٹ, سبزی
);

CREATE TABLE packings (
  id   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL                           -- Product Description
);

CREATE TABLE products (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_ur     VARCHAR(40) NOT NULL UNIQUE,     -- ProductUName
  name_en     TEXT,
  code        VARCHAR(15),                     -- Code
  category_id INT REFERENCES categories(id),   -- CategoryID
  packing_id  INT REFERENCES packings(id),     -- DescrID
  direction   VARCHAR(8) NOT NULL DEFAULT 'outgoing'
              CHECK (direction IN ('outgoing','incoming')),  -- TypeID روانگی / آمد
  muqadmi     NUMERIC(14,2) NOT NULL DEFAULT 0,              -- Muqadmi
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE product_prices (
  id         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area_id    INT NOT NULL REFERENCES areas(id),
  product_id INT NOT NULL REFERENCES products(id),
  rate       NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Prices.Rate
  incentive  NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Prices.Incentive
  UNIQUE (area_id, product_id)
);

-- Parties (customers and suppliers in one table)
CREATE TABLE parties (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code          VARCHAR(10),
  name          TEXT NOT NULL,                  -- CompanyName
  contact_name  TEXT,                           -- ContactName
  address       TEXT,
  city          TEXT,
  area_id       INT REFERENCES areas(id),
  locality_id   INT REFERENCES localities(id),
  phone         VARCHAR(24),
  phone2        VARCHAR(24),
  mobile        VARCHAR(24),                    -- MoblieNo
  whatsapp      VARCHAR(24),
  is_customer   BOOLEAN NOT NULL DEFAULT FALSE,
  is_supplier   BOOLEAN NOT NULL DEFAULT FALSE,
  include_in_ar BOOLEAN NOT NULL DEFAULT TRUE,  -- PrintAR
  default_local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,  -- Suppliers.LocFreight
  default_mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,  -- Suppliers.Mazdoori
  default_return_rate   NUMERIC(14,2) NOT NULL DEFAULT 0,  -- Suppliers.Return
  business_type TEXT,
  active        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX parties_area ON parties(area_id);

CREATE TABLE supplier_product_rates (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id   INT NOT NULL REFERENCES parties(id),
  product_id    INT NOT NULL REFERENCES products(id),
  local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,
  mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (supplier_id, product_id)
);

-- Chart of accounts. type: 1 asset, 2 liability, 3 equity, 4 revenue,
-- 5 cogs, 6 expense, 7 other_revenue, 8 other_expense
CREATE TABLE accounts (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code         VARCHAR(12) NOT NULL UNIQUE,    -- Account[-Sub Account]
  name         TEXT NOT NULL,                  -- Account Description [/ Sub]
  type         SMALLINT NOT NULL CHECK (type BETWEEN 1 AND 8),
  report_group TEXT,                           -- GL Report Groups.Group Name
  parent_id    INT REFERENCES accounts(id),
  is_control   BOOLEAN NOT NULL DEFAULT FALSE, -- AR 1040, AP 2000: party required
  is_cash      BOOLEAN NOT NULL DEFAULT FALSE,
  active       BOOLEAN NOT NULL DEFAULT TRUE
);

-- Vouchers and ledger
CREATE TABLE vouchers (
  id                INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voucher_no        VARCHAR(20) NOT NULL UNIQUE,
  type              VARCHAR(3) NOT NULL
                    CHECK (type IN ('SUM','REC','PAY','EXP','JV','OB','CHN','TRF','BRD')),
  date              DATE NOT NULL,
  narration         TEXT,
  source_summary_id INT,                       -- FK added after summaries
  source_challan_id INT,
  reverses_id       INT REFERENCES vouchers(id),
  legacy_ref        VARCHAR(15)                -- old GLID
);
CREATE INDEX v_date ON vouchers(date);

CREATE TABLE ledger_entries (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voucher_id  INT NOT NULL REFERENCES vouchers(id),
  account_id  INT NOT NULL REFERENCES accounts(id),
  party_id    INT REFERENCES parties(id),      -- ARAPNo
  date        DATE NOT NULL,                   -- copy of voucher date, for indexes
  debit       NUMERIC(14,2) NOT NULL DEFAULT 0,
  credit      NUMERIC(14,2) NOT NULL DEFAULT 0,
  description TEXT,                            -- Source
  CHECK (debit >= 0 AND credit >= 0),
  CHECK ((debit = 0) <> (credit = 0))          -- exactly one side non-zero
);
CREATE INDEX le_acc_party_date ON ledger_entries(account_id, party_id, date);
CREATE INDEX le_voucher ON ledger_entries(voucher_id);

-- Challans (van trips)
CREATE TABLE challans (
  id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challan_no      VARCHAR(20) NOT NULL UNIQUE,
  date            DATE NOT NULL,
  van_no          VARCHAR(50),
  driver_phone    VARCHAR(24),                 -- MobileNo
  remarks         TEXT,
  driver_payment  NUMERIC(14,2) NOT NULL DEFAULT 0,
  driver_received NUMERIC(14,2) NOT NULL DEFAULT 0,  -- DrivRec
  other_expense   NUMERIC(14,2) NOT NULL DEFAULT 0,
  van_mazdoori    NUMERIC(14,2) NOT NULL DEFAULT 0,  -- SummMazdoori
  status          VARCHAR(8) NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','final','reversed')),
  voucher_id      INT REFERENCES vouchers(id)
);

-- Summaries (one van load)
CREATE TABLE summaries (
  id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_no         VARCHAR(20) NOT NULL UNIQUE,
  date               DATE NOT NULL,                  -- SummaryDate
  with_summary       BOOLEAN NOT NULL DEFAULT TRUE,  -- Type_ID 1/2
  to_area_id         INT NOT NULL REFERENCES areas(id),   -- ToCity
  from_city          TEXT,                           -- FromCity
  customer_id        INT NOT NULL REFERENCES parties(id), -- CustomerID
  van_no             VARCHAR(15),                    -- VanNo
  driver_name        TEXT,                           -- DriverName
  driver_phone       VARCHAR(24),
  arrival_date       DATE,                           -- ArivalDate
  arrival_time       TIME,                           -- ArivalTime
  day_part           VARCHAR(8) CHECK (day_part IN ('subah','dopahar','shaam','raat')), -- DayIght
  comments           TEXT,
  driver_freight     NUMERIC(14,2) NOT NULL DEFAULT 0,  -- DrivFreight
  driver_freight_zero_reason TEXT,                      -- required if driver_freight = 0 on finalize
  driver_payment     NUMERIC(14,2) NOT NULL DEFAULT 0,  -- DrivPayment (advance; not in profit)
  ontime_incentive   NUMERIC(14,2) NOT NULL DEFAULT 0,  -- TempIncen (printed only)
  incentive_paid     NUMERIC(14,2) NOT NULL DEFAULT 0,  -- Incentive
  incentive_received NUMERIC(14,2) NOT NULL DEFAULT 0,  -- IncentiveRec
  van_expense        NUMERIC(14,2) NOT NULL DEFAULT 0,  -- VanExpense
  other_expense      NUMERIC(14,2) NOT NULL DEFAULT 0,  -- OtherExpense
  other_income       NUMERIC(14,2) NOT NULL DEFAULT 0,  -- OtherIncome
  -- stored totals, always recomputed by computeSummary()
  total_qty          NUMERIC(12,2) NOT NULL DEFAULT 0,  -- TQty
  sale_total         NUMERIC(14,2) NOT NULL DEFAULT 0,  -- ARSaleTotal
  cost_total         NUMERIC(14,2) NOT NULL DEFAULT 0,  -- CostTotal
  customer_net       NUMERIC(14,2) NOT NULL DEFAULT 0,  -- Account
  profit             NUMERIC(14,2) NOT NULL DEFAULT 0,  -- PLoss
  legacy_profit      NUMERIC(14,2),                     -- old stored PLoss, migration only
  previous_balance   NUMERIC(14,2) NOT NULL DEFAULT 0,  -- PreBal (snapshot for print)
  status             VARCHAR(8) NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft','final','reversed')),
  voucher_id         INT REFERENCES vouchers(id),
  challan_id         INT REFERENCES challans(id),
  printed_at         TIMESTAMPTZ                         -- PrintInv
);
CREATE INDEX sum_date ON summaries(date);
CREATE INDEX sum_customer ON summaries(customer_id);
CREATE INDEX sum_status ON summaries(status);
ALTER TABLE vouchers ADD FOREIGN KEY (source_summary_id) REFERENCES summaries(id);
ALTER TABLE vouchers ADD FOREIGN KEY (source_challan_id) REFERENCES challans(id);

CREATE TABLE summary_lines (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_id    INT NOT NULL REFERENCES summaries(id) ON DELETE CASCADE,
  product_id    INT NOT NULL REFERENCES products(id),
  supplier_id   INT NOT NULL REFERENCES parties(id),
  qty           NUMERIC(12,2) NOT NULL DEFAULT 0,   -- Quantity
  unit_price    NUMERIC(14,2) NOT NULL DEFAULT 0,   -- UnitPrice
  return_rate   NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Return
  local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,   -- LocFreight
  mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Mazdoori
  packing       NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Packing
  incentive     NUMERIC(14,2) NOT NULL DEFAULT 0,   -- Incentive
  net_price     NUMERIC(14,2) NOT NULL DEFAULT 0,   -- NetPrice (computed)
  line_cost     NUMERIC(14,2) NOT NULL DEFAULT 0,   -- COGS (computed)
  line_total    NUMERIC(14,2) NOT NULL DEFAULT 0    -- qty × net_price
);
CREATE INDEX sl_summary ON summary_lines(summary_id);
CREATE INDEX sl_supplier ON summary_lines(supplier_id);

CREATE TABLE summary_line_splits (
  id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  line_id         INT NOT NULL REFERENCES summary_lines(id) ON DELETE CASCADE,
  customer_id     INT REFERENCES parties(id),
  qty             NUMERIC(12,2) NOT NULL DEFAULT 0,
  balance_qty     NUMERIC(12,2) NOT NULL DEFAULT 0,  -- Bal_Quantity
  transferred_qty NUMERIC(12,2) NOT NULL DEFAULT 0,  -- Transf_Quantity
  bata_no         VARCHAR(10)
);

CREATE TABLE transfers (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_id    INT NOT NULL REFERENCES summaries(id),
  from_party_id INT REFERENCES parties(id),          -- CompanyID
  serial        VARCHAR(50) NOT NULL,                -- Serial
  qty           NUMERIC(12,2) NOT NULL DEFAULT 0,    -- Quantity
  freight       NUMERIC(14,2) NOT NULL DEFAULT 0,    -- Freight
  return_amount NUMERIC(14,2) NOT NULL DEFAULT 0     -- Return
);

CREATE TABLE challan_summaries (
  challan_id INT NOT NULL REFERENCES challans(id),
  summary_id INT NOT NULL UNIQUE REFERENCES summaries(id),  -- a summary is in at most one challan
  PRIMARY KEY (challan_id, summary_id)
);

-- Settings (one row)
CREATE TABLE settings (
  id               INT PRIMARY KEY CHECK (id = 1),
  firm_name_ur     TEXT, firm_name_en TEXT,
  address_ur       TEXT, address_en   TEXT,
  bill_header      TEXT, bill_footer  TEXT,
  logo             BYTEA,
  ar_account_id    INT REFERENCES accounts(id),
  ap_account_id    INT REFERENCES accounts(id),
  cash_account_id  INT REFERENCES accounts(id),
  freight_account_id INT REFERENCES accounts(id),
  locked_until     DATE
);

-- Migration helper
CREATE TABLE id_map (
  legacy_source VARCHAR(8) NOT NULL,
  table_name    VARCHAR(40) NOT NULL,
  legacy_id     INT NOT NULL,
  new_id        INT NOT NULL,
  PRIMARY KEY (legacy_source, table_name, legacy_id)
);
```

## 3.3 Phase 5 tables (same pattern)

| Table | Columns |
| --- | --- |
| bardana\_items | id, name (crate, sack...), unit\_value |
| bardana\_moves | id, date, party\_id, direction (out / in), summary\_id (optional), remarks |
| bardana\_move\_lines | id, move\_id, item\_id, qty |
| bank\_accounts | id, account\_id (FK accounts), bank\_name, account\_no |
| cheque\_books | id, bank\_account\_id, first\_no, last\_no |
| cheques | id, cheque\_book\_id, cheque\_no, date, party\_id, amount, status (issued / cleared / cancelled), voucher\_id |

## 3.4 Rules enforced by the database (not only the app)

- `ledger_entries`: exactly one of debit / credit is non-zero (check above; same rule as the old VBA).
- Every voucher balances: a trigger that runs at commit (PostgreSQL: deferred constraint trigger) rejects any voucher whose Σ debit ≠ Σ credit. On a database without deferred triggers, do the check in the same transaction before commit and never write ledger rows outside the posting function.
- A trigger rejects AR/AP lines (`accounts.is_control = true`) without `party_id`.
- A trigger rejects inserts or updates dated on or before `settings.locked_until`.
- Foreign keys on every link; no cascading delete on anything posted.

Example PostgreSQL balance trigger:

```sql
CREATE FUNCTION check_voucher_balanced() RETURNS trigger AS $$
DECLARE d NUMERIC; c NUMERIC;
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO d, c
  FROM ledger_entries WHERE voucher_id = NEW.voucher_id;
  IF d <> c THEN
    RAISE EXCEPTION 'Voucher % is not balanced: debit % credit %', NEW.voucher_id, d, c;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balanced
AFTER INSERT OR UPDATE ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_voucher_balanced();
```
