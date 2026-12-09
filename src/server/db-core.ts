/**
 * Database access. NUMERIC comes back as a string (never a JS float) and DATE
 * as 'YYYY-MM-DD', so money stays exact end to end.
 */
import pg from "pg";

pg.types.setTypeParser(1082, (v) => v); // DATE
pg.types.setTypeParser(20, (v) => Number(v)); // BIGINT ids and counts

export type Db = pg.Pool | pg.PoolClient;

const g = globalThis as unknown as { __mandiPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!g.__mandiPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__mandiPool = new pg.Pool({ connectionString: url, max: 10 });
  }
  return g.__mandiPool;
}

/** Runs fn inside one transaction; rolls back on any error (including the deferred balance check at COMMIT). */
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function q<T extends pg.QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  db: Db = pool(),
): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

export async function one<T extends pg.QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  db: Db = pool(),
): Promise<T | undefined> {
  return (await db.query<T>(sql, params)).rows[0];
}
