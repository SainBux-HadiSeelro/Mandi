import { str } from "@/components/Pager";
import { Icon } from "@/components/Icon";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { pool, q } from "@/server/db";
import { expenseHeads, expenses } from "@/server/expenses";
import { getT } from "@/server/lang";
import { ExpenseForm } from "./ExpenseForm";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

/** Expenses: add one, and see every expense in a date range with totals by head. */
export default async function ExpensesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const today = businessToday();
  const from = str(sp.from) ?? `${today.slice(0, 8)}01`;
  const to = str(sp.to) ?? today;
  const account = Number(str(sp.account)) || null;
  const db = pool();
  const [heads, cashAccounts, data] = await Promise.all([
    expenseHeads(db),
    q<{ value: number; label: string }>("SELECT id AS value, code || ' ' || name AS label FROM accounts WHERE active AND is_cash ORDER BY code"),
    expenses(db, { from, to, account }),
  ]);
  const canWrite = can(user.role, "vouchers.write");
  return (
    <>
      <h1>{t("expenses")}</h1>
      {canWrite && <ExpenseForm today={today} heads={heads} cashAccounts={cashAccounts} L={labels(lang)} />}

      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={to} /></div>
        <div className="field grow"><label>{t("expense_head")}</label>
          <select name="account" defaultValue={account ?? ""}><option value="">{t("all")}</option>{heads.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <button type="submit" className="secondary"><Icon name="search" />{t("search")}</button>
      </form>

      <div className="cards">
        <div className="stat" style={{ "--c": "#dc2626" } as React.CSSProperties}>
          <span className="stat-icon"><Icon name="wallet" size={26} /></span>
          <div className="label">{t("total_expenses")}</div>
          <div className="value num">{n(data.total)}</div>
          <div className="muted num">{from} → {to}</div>
        </div>
      </div>

      <h2><Icon name="reports" />{t("expenses_by_head")}</h2>
      <div className="table-wrap" style={{ marginBottom: "1rem" }}>
        <table>
          <thead><tr><th>{t("expense_head")}</th><th className="num">{t("amount")}</th></tr></thead>
          <tbody>
            {data.heads.map((h) => (
              <tr key={h.account_id}><td><a href={`?from=${from}&to=${to}&account=${h.account_id}`}>{h.account}</a></td><td className="num">{n(h.amount)}</td></tr>
            ))}
            {data.heads.length === 0 && <tr><td colSpan={2} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
          <tfoot><tr><th>{t("total")}</th><th className="num">{n(data.total)}</th></tr></tfoot>
        </table>
      </div>

      <h2><Icon name="vouchers" />{t("expense_entries")}</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("date")}</th><th>{t("voucher")}</th><th>{t("expense_head")}</th><th>{t("description")}</th><th className="num">{t("amount")}</th></tr></thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id}><td className="num">{r.date}</td><td dir="ltr">{r.voucher_no}</td><td>{r.account}</td><td style={{ whiteSpace: "normal" }}>{r.description}</td><td className="num">{n(r.amount)}</td></tr>
            ))}
            {data.rows.length === 0 && <tr><td colSpan={5} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
