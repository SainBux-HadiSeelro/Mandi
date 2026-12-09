-- Review screens after the migration (spec 04 §4.10).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- An old row on 6450 moved to the right account by a journal voucher. One move per row.
CREATE TABLE review_reassignments (
  entry_id    INT PRIMARY KEY REFERENCES ledger_entries(id),
  voucher_id  INT NOT NULL REFERENCES vouchers(id),
  account_id  INT NOT NULL REFERENCES accounts(id),
  party_id    INT REFERENCES parties(id),
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A summary whose recomputed profit differs from the old PLoss, marked as checked.
CREATE TABLE review_profit (
  summary_id  INT PRIMARY KEY REFERENCES summaries(id),
  note        TEXT,
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Near-duplicate masters merged into one. The old record stays (posted rows point at it), inactive.
ALTER TABLE parties  ADD COLUMN merged_into_id INT REFERENCES parties(id);
ALTER TABLE areas    ADD COLUMN merged_into_id INT REFERENCES areas(id);
ALTER TABLE products ADD COLUMN merged_into_id INT REFERENCES products(id);
CREATE TABLE review_merges (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        VARCHAR(8) NOT NULL CHECK (kind IN ('party','area','product')),
  from_id     INT NOT NULL,
  into_id     INT NOT NULL,
  voucher_id  INT REFERENCES vouchers(id),
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, from_id)
);
