/** Dashboard figures (spec 04 §4.2). Everything is summed from summaries and ledger_entries. */
import { businessToday } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import type { Actor } from "./actor";
import { one, q } from "./db-core";

/** Net profit = Σ revenue (4, 7) − Σ COGS (5) − Σ expenses (6, 8), posted vouchers only (spec 2.8). */
export async function netProfitBetween(from: string, to: string): Promise<string> {
  const r = await one<{ p: string }>(
    `SELECT COALESCE(SUM(CASE WHEN a.type IN (4,7) THEN le.credit - le.debit
                              WHEN a.type IN (5,6,8) THEN -(le.debit - le.credit) ELSE 0 END), 0)::numeric(14,2)::text AS p
     FROM ledger_entries le JOIN accounts a ON a.id = le.account_id
     WHERE le.date BETWEEN $1 AND $2`,
    [from, to],
  );
  return r!.p;
}

/** Freight margin = Σ profit of final summaries (spec 2.8). */
export async function freightMarginBetween(from: string, to: string): Promise<string> {
  const r = await one<{ p: string }>(
    "SELECT COALESCE(SUM(profit), 0)::text AS p FROM summaries WHERE status = 'final' AND date BETWEEN $1 AND $2",
    [from, to],
  );
  return r!.p;
}

export async function dashboard(actor: Actor) {
  requirePermission(actor.role, "summary.view");
  const today = businessToday();
  const monthStart = `${today.slice(0, 7)}-01`;
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const [todayRow, drafts, balances, monthMargin, monthNet, yearMargin, yearNet, top] = await Promise.all([
    one<{ n: number; qty: string; sale: string }>(
      "SELECT count(*)::int AS n, COALESCE(sum(total_qty),0)::text AS qty, COALESCE(sum(sale_total),0)::text AS sale FROM summaries WHERE date = $1",
      [today],
    ),
    one<{ n: number; old: number }>(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE date < ($1::date - 2))::int AS old FROM summaries WHERE status <> 'final'`,
      [today],
    ),
    one<{ cash: string; ar: string; ap: string }>(
      `SELECT
         COALESCE(SUM(le.debit - le.credit) FILTER (WHERE a.code = '1004'), 0)::text AS cash,
         COALESCE(SUM(le.debit - le.credit) FILTER (WHERE a.code = '1040'), 0)::text AS ar,
         COALESCE(SUM(le.credit - le.debit) FILTER (WHERE a.code = '2000'), 0)::text AS ap
       FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE a.code IN ('1004','1040','2000')`,
    ),
    freightMarginBetween(monthStart, today),
    netProfitBetween(monthStart, today),
    freightMarginBetween(yearStart, today),
    netProfitBetween(yearStart, today),
    q<{ id: number; name: string; whatsapp: string | null; balance: string }>(
      `SELECT p.id, p.name, COALESCE(p.whatsapp, p.mobile) AS whatsapp, SUM(le.debit - le.credit)::text AS balance
       FROM ledger_entries le JOIN accounts a ON a.id = le.account_id AND a.code = '1040'
       JOIN parties p ON p.id = le.party_id
       GROUP BY p.id HAVING SUM(le.debit - le.credit) > 0
       ORDER BY SUM(le.debit - le.credit) DESC LIMIT 10`,
    ),
  ]);
  return { today, todayRow: todayRow!, drafts: drafts!, balances: balances!, monthMargin, monthNet, yearMargin, yearNet, top };
}

/** wa.me link with a short Urdu reminder (spec 05 §5.4). Pakistani numbers 03xx… become 923xx…. */
export function whatsappLink(phone: string | null, text: string): string | null {
  if (!phone) return null;
  let n = phone.replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("0")) n = `92${n.slice(1)}`;
  if (n.length < 10) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
