/**
 * Number formats. Spec 02, section 2.9. The counter itself comes from a
 * database sequence taken inside the posting transaction; these only format.
 */
import type { VoucherType } from "./voucher";

/** Season-year summary number, e.g. 2027-0001. */
export function formatSummaryNo(year: number, seq: number): string {
  return `${year}-${String(seq).padStart(4, "0")}`;
}

/** Migrated summaries keep the old SummaryID: L19-<id> or L22-<id>. */
export function legacySummaryNo(source: "db2019" | "db2022", oldId: number): string {
  return `${source === "db2019" ? "L19" : "L22"}-${oldId}`;
}

/** Voucher number <type>-<yyyy>-<seq>, e.g. REC-2027-0042. SUM vouchers use SUM-<summary_no>. */
export function formatVoucherNo(type: VoucherType, year: number, seq: number): string {
  return `${type}-${year}-${String(seq).padStart(4, "0")}`;
}

export function formatChallanNo(year: number, seq: number): string {
  return `CH-${year}-${String(seq).padStart(4, "0")}`;
}

/** Business date "today" in Asia/Karachi, as YYYY-MM-DD. */
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now);
}
