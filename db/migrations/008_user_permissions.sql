-- Per-user permissions chosen by the owner (admin). NULL = the role's defaults.
-- Admins always have every permission; 'admin' itself is never grantable here.
ALTER TABLE users ADD COLUMN permissions TEXT[];
ALTER TABLE users ADD CONSTRAINT users_permissions_no_admin CHECK (permissions IS NULL OR NOT ('admin' = ANY (permissions)));
