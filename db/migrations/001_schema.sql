-- Mandi app schema. Spec 03 (database schema), with the rules of 3.4 enforced here.
-- PostgreSQL 14+.

-- ---------------------------------------------------------------- users
CREATE TABLE users (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      VARCHAR(50) NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(12) NOT NULL DEFAULT 'data_entry'
                CHECK (role IN ('admin','accountant','data_entry','viewer')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until  TIMESTAMPTZ
);

CREATE TABLE sessions (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash  CHAR(64) NOT NULL UNIQUE,          -- sha256 of the cookie token
  user_id     INT NOT NULL REFERENCES users(id),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE audit_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INT REFERENCES users(id),
  action      VARCHAR(20) NOT NULL,          -- create | update | finalize | reverse | delete | login | deactivate
  table_name  VARCHAR(40) NOT NULL,
  record_id   INT,
  before_json JSONB,
  after_json  JSONB,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- places
CREATE TABLE regions (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  include_in_ar BOOLEAN NOT NULL DEFAULT TRUE,
  work_day      TEXT,
  active        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE areas (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      VARCHAR(5) UNIQUE,
  name      TEXT NOT NULL,
  region_id INT REFERENCES regions(id),
  active    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE localities (
  id     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name   TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------------------------------------------------------------- products
CREATE TABLE categories (
  id   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(25) NOT NULL UNIQUE
);

CREATE TABLE packings (
  id   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE products (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_ur     VARCHAR(40) NOT NULL UNIQUE,
  name_en     TEXT,
  code        VARCHAR(15),
  category_id INT REFERENCES categories(id),
  packing_id  INT REFERENCES packings(id),
  direction   VARCHAR(8) NOT NULL DEFAULT 'outgoing' CHECK (direction IN ('outgoing','incoming')),
  muqadmi     NUMERIC(14,2) NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE product_prices (
  id         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area_id    INT NOT NULL REFERENCES areas(id),
  product_id INT NOT NULL REFERENCES products(id),
  rate       NUMERIC(14,2) NOT NULL DEFAULT 0,
  incentive  NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (area_id, product_id)
);

-- ---------------------------------------------------------------- parties
CREATE TABLE parties (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code          VARCHAR(10),
  name          TEXT NOT NULL,
  contact_name  TEXT,
  address       TEXT,
  city          TEXT,
  area_id       INT REFERENCES areas(id),
  locality_id   INT REFERENCES localities(id),
  phone         VARCHAR(24),
  phone2        VARCHAR(24),
  mobile        VARCHAR(24),
  whatsapp      VARCHAR(24),
  is_customer   BOOLEAN NOT NULL DEFAULT FALSE,
  is_supplier   BOOLEAN NOT NULL DEFAULT FALSE,
  include_in_ar BOOLEAN NOT NULL DEFAULT TRUE,
  default_local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,
  default_mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,
  default_return_rate   NUMERIC(14,2) NOT NULL DEFAULT 0,
  business_type TEXT,
  active        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX parties_area ON parties(area_id);
CREATE INDEX parties_name ON parties(name);

CREATE TABLE supplier_product_rates (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id   INT NOT NULL REFERENCES parties(id),
  product_id    INT NOT NULL REFERENCES products(id),
  local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,
  mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (supplier_id, product_id)
);

-- ---------------------------------------------------------------- accounts
-- type: 1 asset, 2 liability, 3 equity, 4 revenue, 5 cogs, 6 expense, 7 other_revenue, 8 other_expense
CREATE TABLE accounts (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code         VARCHAR(12) NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  type         SMALLINT NOT NULL CHECK (type BETWEEN 1 AND 8),
  report_group TEXT,
  parent_id    INT REFERENCES accounts(id),
  is_control   BOOLEAN NOT NULL DEFAULT FALSE,
  is_cash      BOOLEAN NOT NULL DEFAULT FALSE,
  active       BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------------------------------------------------------------- vouchers
CREATE TABLE vouchers (
  id                INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voucher_no        VARCHAR(20) NOT NULL UNIQUE,
  type              VARCHAR(3) NOT NULL CHECK (type IN ('SUM','REC','PAY','EXP','JV','OB','CHN','TRF','BRD')),
  date              DATE NOT NULL,
  narration         TEXT,
  source_summary_id INT,
  source_challan_id INT,
  reverses_id       INT REFERENCES vouchers(id),
  legacy_ref        VARCHAR(15)
);
CREATE INDEX v_date ON vouchers(date);
CREATE INDEX v_type_date ON vouchers(type, date);

CREATE TABLE ledger_entries (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voucher_id  INT NOT NULL REFERENCES vouchers(id),
  account_id  INT NOT NULL REFERENCES accounts(id),
  party_id    INT REFERENCES parties(id),
  date        DATE NOT NULL,
  debit       NUMERIC(14,2) NOT NULL DEFAULT 0,
  credit      NUMERIC(14,2) NOT NULL DEFAULT 0,
  description TEXT,
  CHECK (debit >= 0 AND credit >= 0),
  CHECK ((debit = 0) <> (credit = 0))
);
CREATE INDEX le_acc_party_date ON ledger_entries(account_id, party_id, date);
CREATE INDEX le_party ON ledger_entries(party_id);
CREATE INDEX le_voucher ON ledger_entries(voucher_id);

-- ---------------------------------------------------------------- challans
CREATE TABLE challans (
  id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challan_no      VARCHAR(20) NOT NULL UNIQUE,
  date            DATE NOT NULL,
  van_no          VARCHAR(50),
  driver_phone    VARCHAR(24),
  remarks         TEXT,
  driver_payment  NUMERIC(14,2) NOT NULL DEFAULT 0,
  driver_received NUMERIC(14,2) NOT NULL DEFAULT 0,
  other_expense   NUMERIC(14,2) NOT NULL DEFAULT 0,
  van_mazdoori    NUMERIC(14,2) NOT NULL DEFAULT 0,
  status          VARCHAR(8) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final','reversed')),
  voucher_id      INT REFERENCES vouchers(id)
);

-- ---------------------------------------------------------------- summaries
CREATE TABLE summaries (
  id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_no         VARCHAR(20) NOT NULL UNIQUE,
  date               DATE NOT NULL,
  with_summary       BOOLEAN NOT NULL DEFAULT TRUE,
  to_area_id         INT NOT NULL REFERENCES areas(id),
  from_city          TEXT,
  customer_id        INT NOT NULL REFERENCES parties(id),
  van_no             VARCHAR(15),
  driver_name        TEXT,
  driver_phone       VARCHAR(24),
  arrival_date       DATE,
  arrival_time       TIME,
  day_part           VARCHAR(8) CHECK (day_part IN ('subah','dopahar','shaam','raat')),
  comments           TEXT,
  driver_freight     NUMERIC(14,2) NOT NULL DEFAULT 0,
  driver_freight_zero_reason TEXT,
  driver_payment     NUMERIC(14,2) NOT NULL DEFAULT 0,
  ontime_incentive   NUMERIC(14,2) NOT NULL DEFAULT 0,
  incentive_paid     NUMERIC(14,2) NOT NULL DEFAULT 0,
  incentive_received NUMERIC(14,2) NOT NULL DEFAULT 0,
  van_expense        NUMERIC(14,2) NOT NULL DEFAULT 0,
  other_expense      NUMERIC(14,2) NOT NULL DEFAULT 0,
  other_income       NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_qty          NUMERIC(12,2) NOT NULL DEFAULT 0,
  sale_total         NUMERIC(14,2) NOT NULL DEFAULT 0,
  cost_total         NUMERIC(14,2) NOT NULL DEFAULT 0,
  customer_net       NUMERIC(14,2) NOT NULL DEFAULT 0,
  profit             NUMERIC(14,2) NOT NULL DEFAULT 0,
  legacy_profit      NUMERIC(14,2),
  previous_balance   NUMERIC(14,2) NOT NULL DEFAULT 0,
  status             VARCHAR(8) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final','reversed')),
  voucher_id         INT REFERENCES vouchers(id),
  challan_id         INT REFERENCES challans(id),
  printed_at         TIMESTAMPTZ
);
CREATE INDEX sum_date ON summaries(date);
CREATE INDEX sum_customer ON summaries(customer_id);
CREATE INDEX sum_status ON summaries(status);
ALTER TABLE vouchers ADD FOREIGN KEY (source_summary_id) REFERENCES summaries(id);
ALTER TABLE vouchers ADD FOREIGN KEY (source_challan_id) REFERENCES challans(id);

CREATE TABLE summary_lines (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_id    INT NOT NULL REFERENCES summaries(id) ON DELETE CASCADE,
  line_no       INT NOT NULL DEFAULT 0,
  product_id    INT NOT NULL REFERENCES products(id),
  supplier_id   INT NOT NULL REFERENCES parties(id),
  qty           NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit_price    NUMERIC(14,2) NOT NULL DEFAULT 0,
  return_rate   NUMERIC(14,2) NOT NULL DEFAULT 0,
  local_freight NUMERIC(14,2) NOT NULL DEFAULT 0,
  mazdoori      NUMERIC(14,2) NOT NULL DEFAULT 0,
  packing       NUMERIC(14,2) NOT NULL DEFAULT 0,
  incentive     NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_price     NUMERIC(14,2) NOT NULL DEFAULT 0,
  line_cost     NUMERIC(14,2) NOT NULL DEFAULT 0,
  line_total    NUMERIC(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX sl_summary ON summary_lines(summary_id);
CREATE INDEX sl_supplier ON summary_lines(supplier_id);

CREATE TABLE summary_line_splits (
  id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  line_id         INT NOT NULL REFERENCES summary_lines(id) ON DELETE CASCADE,
  customer_id     INT REFERENCES parties(id),
  qty             NUMERIC(12,2) NOT NULL DEFAULT 0,
  balance_qty     NUMERIC(12,2) NOT NULL DEFAULT 0,
  transferred_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  bata_no         VARCHAR(10)
);
CREATE INDEX sls_line ON summary_line_splits(line_id);

CREATE TABLE transfers (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  summary_id    INT NOT NULL REFERENCES summaries(id) ON DELETE CASCADE,
  from_party_id INT REFERENCES parties(id),
  serial        VARCHAR(50) NOT NULL,
  qty           NUMERIC(12,2) NOT NULL DEFAULT 0,
  freight       NUMERIC(14,2) NOT NULL DEFAULT 0,
  return_amount NUMERIC(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX tr_summary ON transfers(summary_id);

CREATE TABLE challan_summaries (
  challan_id INT NOT NULL REFERENCES challans(id),
  summary_id INT NOT NULL UNIQUE REFERENCES summaries(id),
  PRIMARY KEY (challan_id, summary_id)
);

-- ---------------------------------------------------------------- settings
CREATE TABLE settings (
  id                 INT PRIMARY KEY CHECK (id = 1),
  firm_name_ur       TEXT, firm_name_en TEXT,
  address_ur         TEXT, address_en   TEXT,
  bill_header        TEXT, bill_footer  TEXT,
  logo               BYTEA,
  ar_account_id      INT REFERENCES accounts(id),
  ap_account_id      INT REFERENCES accounts(id),
  cash_account_id    INT REFERENCES accounts(id),
  freight_account_id INT REFERENCES accounts(id),
  locked_until       DATE
);

-- Numbers per kind per year (summary, voucher type, challan). Taken with
-- INSERT ... ON CONFLICT DO UPDATE ... RETURNING inside the posting
-- transaction, so a rolled-back post never leaves a gap.
CREATE TABLE number_counters (
  kind  VARCHAR(10) NOT NULL,
  year  INT NOT NULL,
  last  INT NOT NULL,
  PRIMARY KEY (kind, year)
);

CREATE TABLE id_map (
  legacy_source VARCHAR(8) NOT NULL,
  table_name    VARCHAR(40) NOT NULL,
  legacy_id     INT NOT NULL,
  new_id        INT NOT NULL,
  PRIMARY KEY (legacy_source, table_name, legacy_id)
);

-- ---------------------------------------------------------------- audit columns on every table
CREATE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','sessions','regions','areas','localities','categories','packings','products',
    'product_prices','parties','supplier_product_rates','accounts','vouchers','ledger_entries','challans',
    'summaries','summary_lines','summary_line_splits','transfers','challan_summaries','settings']
  LOOP
    EXECUTE format('ALTER TABLE %I
      ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN created_by INT REFERENCES users(id),
      ADD COLUMN legacy_source VARCHAR(8) CHECK (legacy_source IN (''db2019'',''db2022'')),
      ADD COLUMN legacy_id INT', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',
      t || '_touch', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- 3.4 rules in the database

-- Every voucher balances, checked at commit.
CREATE FUNCTION check_voucher_balanced() RETURNS trigger AS $$
DECLARE d NUMERIC; c NUMERIC; n INT;
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0), COUNT(*) INTO d, c, n
  FROM ledger_entries WHERE voucher_id = NEW.voucher_id;
  IF d <> c THEN
    RAISE EXCEPTION 'Voucher % is not balanced: debit % credit %', NEW.voucher_id, d, c
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balanced
AFTER INSERT OR UPDATE ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_voucher_balanced();

-- AR/AP (control) lines need a party; the line date is the voucher date.
CREATE FUNCTION check_ledger_line() RETURNS trigger AS $$
DECLARE ctl BOOLEAN; vdate DATE;
BEGIN
  SELECT is_control INTO ctl FROM accounts WHERE id = NEW.account_id;
  IF ctl AND NEW.party_id IS NULL THEN
    RAISE EXCEPTION 'Account % is a control account (AR/AP): party is required', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT date INTO vdate FROM vouchers WHERE id = NEW.voucher_id;
  NEW.date := vdate;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_line_check BEFORE INSERT OR UPDATE ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION check_ledger_line();

-- Nothing posted is changed or deleted: reverse with a mirror voucher instead.
CREATE FUNCTION forbid_posted_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Posted % rows cannot be changed or deleted; reverse the voucher instead', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION forbid_posted_change();
CREATE TRIGGER voucher_no_delete BEFORE DELETE ON vouchers
FOR EACH ROW EXECUTE FUNCTION forbid_posted_change();

-- Period lock: nothing dated on or before settings.locked_until may change.
CREATE FUNCTION check_period_lock() RETURNS trigger AS $$
DECLARE lock_date DATE; d_new DATE; d_old DATE;
BEGIN
  SELECT locked_until INTO lock_date FROM settings WHERE id = 1;
  IF lock_date IS NULL THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP <> 'DELETE' THEN d_new := NEW.date; END IF;
  IF TG_OP <> 'INSERT' THEN d_old := OLD.date; END IF;
  IF (d_new IS NOT NULL AND d_new <= lock_date) OR (d_old IS NOT NULL AND d_old <= lock_date) THEN
    RAISE EXCEPTION 'Period is locked up to %', lock_date USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER vouchers_lock BEFORE INSERT OR UPDATE OR DELETE ON vouchers
FOR EACH ROW EXECUTE FUNCTION check_period_lock();
CREATE TRIGGER summaries_lock BEFORE INSERT OR UPDATE OR DELETE ON summaries
FOR EACH ROW EXECUTE FUNCTION check_period_lock();
CREATE TRIGGER challans_lock BEFORE INSERT OR UPDATE OR DELETE ON challans
FOR EACH ROW EXECUTE FUNCTION check_period_lock();

-- A final summary is read-only. The only change allowed is the status move
-- final -> draft done by a reversal (plus voucher_id / challan_id / printed_at links).
CREATE FUNCTION check_summary_final() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'final' OR OLD.voucher_id IS NOT NULL THEN
      RAISE EXCEPTION 'Summary % is posted and cannot be deleted', OLD.summary_no USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'final' AND NEW.status = 'final' THEN
    IF (to_jsonb(NEW) - ARRAY['voucher_id','challan_id','printed_at','updated_at'])
       IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['voucher_id','challan_id','printed_at','updated_at']) THEN
      RAISE EXCEPTION 'Summary % is final and cannot be edited; reverse it first', OLD.summary_no
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER summaries_final BEFORE UPDATE OR DELETE ON summaries
FOR EACH ROW EXECUTE FUNCTION check_summary_final();

CREATE FUNCTION check_summary_child_final() RETURNS trigger AS $$
DECLARE sid INT; st TEXT;
BEGIN
  IF TG_TABLE_NAME = 'summary_line_splits' THEN
    SELECT summary_id INTO sid FROM summary_lines WHERE id = COALESCE(NEW.line_id, OLD.line_id);
  ELSIF TG_OP = 'DELETE' THEN sid := OLD.summary_id;
  ELSE sid := NEW.summary_id;
  END IF;
  SELECT status INTO st FROM summaries WHERE id = sid;
  IF st = 'final' THEN
    RAISE EXCEPTION 'Summary % is final; its lines cannot be changed', sid USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER summary_lines_final BEFORE INSERT OR UPDATE OR DELETE ON summary_lines
FOR EACH ROW EXECUTE FUNCTION check_summary_child_final();
CREATE TRIGGER summary_line_splits_final BEFORE INSERT OR UPDATE OR DELETE ON summary_line_splits
FOR EACH ROW EXECUTE FUNCTION check_summary_child_final();
CREATE TRIGGER transfers_final BEFORE INSERT OR UPDATE OR DELETE ON transfers
FOR EACH ROW EXECUTE FUNCTION check_summary_child_final();
