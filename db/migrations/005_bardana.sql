-- Bardana (crates and sacks) lent, sold and returned. Spec 03 §3.6, spec 02 §2.6 (BRD).
CREATE TABLE bardana_items (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  unit_value  NUMERIC(14,2) NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE bardana_moves (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  move_no     VARCHAR(20) NOT NULL UNIQUE,
  date        DATE NOT NULL,
  party_id    INT NOT NULL REFERENCES parties(id),
  direction   VARCHAR(3) NOT NULL CHECK (direction IN ('out','in')),
  summary_id  INT REFERENCES summaries(id),
  remarks     TEXT,
  status      VARCHAR(9) NOT NULL DEFAULT 'final' CHECK (status IN ('final','cancelled')),
  voucher_id  INT REFERENCES vouchers(id)
);
CREATE INDEX bm_party ON bardana_moves(party_id, date);

CREATE TABLE bardana_move_lines (
  id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  move_id  INT NOT NULL REFERENCES bardana_moves(id) ON DELETE CASCADE,
  item_id  INT NOT NULL REFERENCES bardana_items(id),
  qty      NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate     NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (rate >= 0)
);
CREATE INDEX bml_move ON bardana_move_lines(move_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bardana_items','bardana_moves','bardana_move_lines']
  LOOP
    EXECUTE format('ALTER TABLE %I
      ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ADD COLUMN created_by INT REFERENCES users(id),
      ADD COLUMN legacy_source VARCHAR(8) CHECK (legacy_source IN (''db2019'',''db2022'')),
      ADD COLUMN legacy_id INT', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t || '_touch', t);
  END LOOP;
END $$;

CREATE TRIGGER bardana_moves_lock BEFORE INSERT OR UPDATE OR DELETE ON bardana_moves
FOR EACH ROW EXECUTE FUNCTION check_period_lock();

INSERT INTO bardana_items (name, unit_value) VALUES ('کریٹ / Crate', 0), ('بوری / Sack', 0), ('کارٹن / Carton', 0);
