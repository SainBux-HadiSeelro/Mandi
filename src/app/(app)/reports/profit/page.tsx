import { str } from "@/components/Pager";
import type { Key } from "@/lib/i18n";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { profitReport } from "@/server/accounts-reports";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 0 });

export default async function ProfitPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { t } = await getT();
  const sp = await searchParams;
  const today = businessToday();
  const from = str(sp.from) ?? `${today.slice(0, 4)}-01-01`;
  const to = str(sp.to) ?? today;
  const g = (str(sp.group) ?? "month") as "day" | "month" | "year";
  const r = await profitReport(user, from, to, ["day", "month", "year"].includes(g) ? g : "month");
  return (
    <>
      <h1>{t("profit_report")}</h1>
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={to} /></div>
        <div className="field"><label>{t("group_by")}</label>
          <select name="group" defaultValue={r.groupBy}><option value="day">{t("day")}</option><option value="month">{t("month")}</option><option value="year">{t("year")}</option></select></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {r.legacy6450 && <div className="msg error">{t("warn_6450")} · <a href="/review/6450">{t("review_6450")}</a></div>}
      <div className="cards">
        <div className="stat"><div className="label">{t("freight_margin")}</div><div className="value num">{n(r.margin)}</div></div>
        <div className="stat"><div className="label">{t("net_profit")}</div><div className="value num">{n(r.net)}</div></div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("period")}</th><th className="num">{t("summaries")}</th><th className="num">{t("qty")}</th><th className="num">{t("sale_total")}</th><th className="num">{t("freight_margin")}</th><th className="num">{t("net_profit")}</th></tr></thead>
          <tbody>{r.periods.map((p) => (
            <tr key={p.period}><td className="num">{r.groupBy === "year" ? p.period.slice(0, 4) : r.groupBy === "month" ? p.period.slice(0, 7) : p.period}</td>
              <td className="num">{p.summaries}</td><td className="num">{n(p.qty)}</td><td className="num">{n(p.sale)}</td><td className="num">{n(p.margin)}</td><td className="num">{n(p.net)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <h2>{t("expenses_by_account")}</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("code")}</th><th>{t("name")}</th><th>{t("type")}</th><th className="num">{t("amount")}</th></tr></thead>
          <tbody>{r.byAccount.map((a) => (
            <tr key={a.code}><td className="num">{a.code}</td><td>{a.name}</td><td>{t(`acct_type_${a.type}` as Key)}</td><td className="num">{n(a.amount)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
