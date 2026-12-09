-- Chart of accounts guards in the database (the service checks the same, with friendlier messages).
CREATE FUNCTION check_account_change() RETURNS trigger AS $$
DECLARE p INT; n INT := 0;
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    p := NEW.parent_id;
    WHILE p IS NOT NULL AND n < 50 LOOP
      IF p = NEW.id THEN
        RAISE EXCEPTION 'Account % cannot be under itself (parent loop)', NEW.code USING ERRCODE = 'check_violation';
      END IF;
      SELECT parent_id INTO p FROM accounts WHERE id = p;
      n := n + 1;
    END LOOP;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.is_control IS DISTINCT FROM OLD.is_control OR NEW.is_cash IS DISTINCT FROM OLD.is_cash)
     AND EXISTS (SELECT 1 FROM ledger_entries WHERE account_id = NEW.id) THEN
    RAISE EXCEPTION 'Account % has entries; its control and cash flags cannot change', NEW.code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER accounts_guard BEFORE INSERT OR UPDATE ON accounts
FOR EACH ROW EXECUTE FUNCTION check_account_change();
