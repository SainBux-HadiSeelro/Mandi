import type { Db } from "./db-core";

export type AuditAction = "create" | "update" | "finalize" | "reverse" | "delete" | "login" | "deactivate" | "activate";

export async function audit(
  db: Db,
  userId: number | null,
  action: AuditAction,
  table: string,
  recordId: number | null,
  before: unknown = null,
  after: unknown = null,
): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (user_id, action, table_name, record_id, before_json, after_json)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, action, table, recordId, before === null ? null : JSON.stringify(before), after === null ? null : JSON.stringify(after)],
  );
}
