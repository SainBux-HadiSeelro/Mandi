-- Secret for signed share links (spec 05 §5.3: public PDF link that expires after 7 days).
ALTER TABLE settings ADD COLUMN share_secret TEXT;
UPDATE settings SET share_secret = md5(random()::text || clock_timestamp()::text) || md5(random()::text || clock_timestamp()::text);
