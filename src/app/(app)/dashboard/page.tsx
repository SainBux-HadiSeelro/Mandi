import Link from "next/link";
import { requireUser } from "@/server/auth";
import { dashboard, whatsappLink } from "@/server/dashboard";
import { getT } from "@/server/lang";

const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 0 });

export default async function Dashboard() {
  const user = await requireUser("summary.view");
  const { t } = await getT();
  const d = await dashboard(user);
  return (
    <>
      <h1>{t("dashboard")}</h1>
      <div className="cards">
        <Link href={`/summaries?from=${d.today}&to=${d.today}`} className="stat" style={{ textDecoration: "none", color: "inherit" }}>
          <div className="label">{t("today_summaries")}</div>
          <div className="value num">{d.todayRow.n}</div>
          <div className="muted num">{t("qty")} {n(d.todayRow.qty)} · {n(d.todayRow.sale)}</div>
        </Link>
        <Link href="/summaries?status=draft" className={`stat ${d.drafts.old > 0 ? "alert" : ""}`} style={{ textDecoration: "none", color: "inherit" }}>
          <div className="label">{t("drafts")}</div>
          <div className="value num">{d.drafts.n}</div>
          {d.drafts.old > 0 && <div className="num" style={{ color: "var(--danger)" }}>{t("old_drafts")}: {d.drafts.old}</div>}
        </Link>
        <div className="stat"><div className="label">{t("cash_in_hand")}</div><div className="value num">{n(d.balances.cash)}</div></div>
        <div className="stat"><div className="label">{t("receivable")}</div><div className="value num">{n(d.balances.ar)}</div></div>
        <div className="stat"><div className="label">{t("payable")}</div><div className="value num">{n(d.balances.ap)}</div></div>
      </div>
      <div className="cards">
        <div className="stat"><div className="label">{t("freight_margin")} · {t("this_month")}</div><div className="value num">{n(d.monthMargin)}</div></div>
        <div className="stat"><div className="label">{t("net_profit")} · {t("this_month")}</div><div className="value num">{n(d.monthNet)}</div></div>
        <div className="stat"><div className="label">{t("freight_margin")} · {t("this_season")}</div><div className="value num">{n(d.yearMargin)}</div></div>
        <div className="stat"><div className="label">{t("net_profit")} · {t("this_season")}</div><div className="value num">{n(d.yearNet)}</div></div>
      </div>
      <h2>{t("top_customers")}</h2>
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
                  <td>{wa && <a href={wa} target="_blank" rel="noreferrer">{t("whatsapp_reminder")}</a>}</td>
                </tr>
              );
            })}
            {d.top.length === 0 && <tr><td colSpan={3} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
