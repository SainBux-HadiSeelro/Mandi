/**
 * Creates the first admin user (or resets its password).
 *   DATABASE_URL=... npx tsx scripts/create-admin.ts <username> <password> [name]
 */
import bcrypt from "bcryptjs";
import pg from "pg";
import { loadEnv } from "./load-env";

loadEnv();

const [username, password, name] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
  console.error("usage: create-admin.ts <username> <password (8+ chars)> [name]");
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const hash = await bcrypt.hash(password, 12);
await client.query(
  `INSERT INTO users (username, name, password_hash, role) VALUES ($1, $2, $3, 'admin')
   ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin',
     active = TRUE, failed_logins = 0, locked_until = NULL`,
  [username, name ?? username, hash],
);
await client.end();
console.log(`admin user "${username}" is ready`);
