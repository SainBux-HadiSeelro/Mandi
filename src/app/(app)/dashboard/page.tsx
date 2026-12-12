import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { redirect } from "next/navigation";
import { can, homeFor } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { dashboard, whatsappLink } from "@/server/dashboard";
import { getT } from "@/server/lang";

const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 0 });
const tone = (c: string) => ({ "--c": c }) as React.CSSProperties;
const Badge = ({ icon }: { icon: IconName }) => <span className="stat-icon"><Icon name={icon} size={26} /></span>;

export default async function Dashboard() {
  const user = await requireUser();
  const { t } = await getT();
  if (!can(user, "summary.view")) {
    const home = homeFor(user);
    if (home && home !== "/dashboard") redirect(home);
    return <><h1>{t("dashboard")}</h1><div className="msg error">{t("no_permissions")}</div></>;
  }
  const d = await dashboard(user);
  // Cash, balances and profit are money figures: only for users allowed "all reports".
  const money = can(user, "reports.all");
  return (
    <>
      <h1>{t("dashboard")}</h1>
      {can(user, "summary.draft") && (
        <div className="quick">
          <Link className="btn" href="/summaries/new" style={tone("#2563eb")}><Icon name="plus" />{t("new_summary")}</Link>
          <Link className="btn" href="/challans/new" style={tone("#ea580c")}><Icon name="challan" />{t("new_challan")}</Link>
          <Link className="btn" href="/bardana" style={tone("#a16207")}><Icon name="bardana" />{t("bardana")}</Link>
          {can(user, "vouchers.write") && can(user, "reports.all") && <Link className="btn" href="/expenses" style={tone("#e11d48")}><Icon name="expense" />{t("new_expense")}</Link>}
          {can(user, "reports.bills") && <Link className="btn" href="/reports" style={tone("#9333ea")}><Icon name="reports" />{t("reports")}</Link>}
        </div>
      )}
      <div className="cards">
        <Link href={`/summaries?from=${d.today}&to=${d.today}`} className="stat" style={tone("#2563eb")}>
          <Badge icon="calendar" />
          <div className="label">{t("today_summaries")}</div>
          <div className="value num">{d.todayRow.n}</div>
          <div className="muted num">{t("qty")} {n(d.todayRow.qty)} · {n(d.todayRow.sale)}</div>
        </Link>
        <Link href="/summaries?status=draft" className={`stat ${d.drafts.old > 0 ? "alert" : ""}`} style={tone(d.drafts.old > 0 ? "#dc2626" : "#d97706")}>
          <Badge icon="draft" />
          <div className="label">{t("drafts")}</div>
          <div className="value num">{d.drafts.n}</div>
          {d.drafts.old > 0 && <div className="num" style={{ color: "var(--danger)" }}>{t("old_drafts")}: {d.drafts.old}</div>}
        </Link>
        {money && <>
        <div className="stat" style={tone("#059669")}><Badge icon="wallet" /><div className="label">{t("cash_in_hand")}</div><div className="value num">{n(d.balances.cash)}</div></div>
        <div className="stat" style={tone("#0891b2")}><Badge icon="receivable" /><div className="label">{t("receivable")}</div><div className="value num">{n(d.balances.ar)}</div></div>
        <div className="stat" style={tone("#db2777")}><Badge icon="payable" /><div className="label">{t("payable")}</div><div className="value num">{n(d.balances.ap)}</div></div>
        </>}
      </div>
      {money && <>
      <div className="cards">
        <div className="stat" style={tone("#7c3aed")}><Badge icon="challan" /><div className="label">{t("freight_margin")} · {t("this_month")}</div><div className="value num">{n(d.monthMargin)}</div></div>
        <div className="stat" style={tone("#16a34a")}><Badge icon="profit" /><div className="label">{t("net_profit")} · {t("this_month")}</div><div className="value num">{n(d.monthNet)}</div></div>
        <div className="stat" style={tone("#4f46e5")}><Badge icon="challan" /><div className="label">{t("freight_margin")} · {t("this_season")}</div><div className="value num">{n(d.yearMargin)}</div></div>
        <div className="stat" style={tone("#0f766e")}><Badge icon="profit" /><div className="label">{t("net_profit")} · {t("this_season")}</div><div className="value num">{n(d.yearNet)}</div></div>
      </div>
      <h2><Icon name="parties" />{t("top_customers")}</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("customer")}</th><th className="num">{t("balance")}</th><th></th></tr></thead>
          <tbody>
            {d.top.map((c) => {
              const wa = whatsappLink(c.whatsapp, `السلام علیکم ${c.name}، آپ کا بقایا ${n(c.balance)} روپے ہے۔ شکریہ`);
              return (
                <tr key={c.id}>
                  <td><Link href={`/parties/${c.id}`}>{c.name}</Link></td>
                  <td className="num">{n(c.balance)}</td>
                  <td>{wa && <a className="wa" href={wa} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={18} />{t("whatsapp_reminder")}</a>}</td>
                </tr>
              );
            })}
            {d.top.length === 0 && <tr><td colSpan={3} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
      </>}
    </>
  );
}
