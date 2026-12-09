import { str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { cashBook } from "@/server/accounts-reports";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import { QuickEntry } from "./QuickEntry";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string) => (Number(v) ? Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }) : "");

export default async function CashBookPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const date = str((await searchParams).date) ?? businessToday();
  const cb = await cashBook(user, date);
  const prev = new Date(`${date}T00:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 1);
  const next = new Date(`${date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const canWrite = can(user.role, "vouchers.write");
  const [parties, expenseAccounts, cashAccounts] = canWrite
    ? await Promise.all([
        q<{ value: number; label: string }>("SELECT id AS value, name AS label FROM parties WHERE active ORDER BY name"),
        q<{ value: number; label: string }>("SELECT id AS value, code || ' ' || name AS label FROM accounts WHERE active AND type IN (5,6,8) AND NOT is_cash AND NOT is_control AND code <> '6450' ORDER BY (type <> 6), code"),
        q<{ value: number; label: string }>("SELECT id AS value, code || ' ' || name AS label FROM accounts WHERE active AND is_cash ORDER BY code"),
      ])
    : [[], [], []];
  return (
    <>
      <form className="toolbar">
        <h1 className="grow">{t("cashbook")}</h1>
        <a className="btn secondary" href={`?date=${prev.toISOString().slice(0, 10)}`}>{t("prev")}</a>
        <input type="date" name="date" defaultValue={date} style={{ width: "auto" }} />
        <button type="submit" className="secondary">{t("search")}</button>
        <a className="btn secondary" href={`?date=${next.toISOString().slice(0, 10)}`}>{t("next")}</a>
      </form>
      {canWrite && <QuickEntry date={date} parties={parties} expenseAccounts={expenseAccounts} cashAccounts={cashAccounts} L={labels(lang)} />}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("voucher")}</th><th>{t("cash_account")}</th><th>{t("party_or_account")}</th><th>{t("description")}</th><th className="num">{t("received")}</th><th className="num">{t("paid")}</th></tr></thead>
          <tbody>
            <tr><td colSpan={4}><b>{t("opening_cash")}</b></td><td className="num" colSpan={2}><b>{Number(cb.opening).toLocaleString("en-PK")}</b></td></tr>
            {cb.rows.map((r, i) => (
              <tr key={i}><td dir="ltr">{r.voucher_no}</td><td>{r.cash_account}</td><td>{r.other}</td><td style={{ whiteSpace: "normal" }}>{r.description}</td><td className="num">{n(r.received)}</td><td className="num">{n(r.paid)}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th colSpan={4}>{t("total")}</th><th className="num">{n(cb.received)}</th><th className="num">{n(cb.paid)}</th></tr>
            <tr><th colSpan={4}>{t("closing_cash")}</th><th className="num" colSpan={2}>{Number(cb.closing).toLocaleString("en-PK")}</th></tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
