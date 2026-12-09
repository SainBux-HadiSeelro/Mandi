import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number | null) => (v === null ? "" : Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }));

export default async function ChallansPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("summary.view");
  const { t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const f = { from: str(sp.from) ?? null, to: str(sp.to) ?? null, van: str(sp.van) ?? null };
  const rows = await q<{ id: number; challan_no: string; date: string; van_no: string | null; status: string; n: number; qty: string; profit: string; costs: string; received: string }>(
    `SELECT ch.id, ch.challan_no, ch.date, ch.van_no, ch.status, count(s.id)::int AS n, COALESCE(sum(s.total_qty), 0) AS qty,
            COALESCE(sum(s.profit), 0) AS profit, ch.driver_payment + ch.van_mazdoori + ch.other_expense AS costs, ch.driver_received AS received
     FROM challans ch LEFT JOIN challan_summaries cs ON cs.challan_id = ch.id LEFT JOIN summaries s ON s.id = cs.summary_id
     WHERE ($1::date IS NULL OR ch.date >= $1) AND ($2::date IS NULL OR ch.date <= $2) AND ($3::text IS NULL OR ch.van_no ILIKE $3)
     GROUP BY ch.id ORDER BY ch.date DESC, ch.id DESC LIMIT $4 OFFSET $5`,
    [f.from, f.to, f.van ? `%${f.van}%` : null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  return (
    <>
      <div className="toolbar">
        <h1 className="grow">{t("challans")}</h1>
        {can(user.role, "summary.draft") && <Link className="btn" href="/challans/new"><Icon name="plus" />{t("new_challan")}</Link>}
      </div>
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={f.from ?? ""} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={f.to ?? ""} /></div>
        <div className="field"><label>{t("van_no")}</label><input name="van" dir="ltr" defaultValue={f.van ?? ""} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("challan_no")}</th><th>{t("date")}</th><th>{t("van_no")}</th><th className="num">{t("summaries_count")}</th><th className="num">{t("qty")}</th><th className="num">{t("challan_profit")}</th><th>{t("status")}</th></tr></thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id}>
                <td dir="ltr"><Link href={`/challans/${r.id}`}>{r.challan_no}</Link></td><td className="num">{r.date}</td><td dir="ltr">{r.van_no}</td>
                <td className="num">{r.n}</td><td className="num">{n(r.qty)}</td>
                <td className="num">{n(Number(r.profit) + Number(r.received) - Number(r.costs))}</td>
                <td><span className={`badge ${r.status === "final" ? "final" : "draft"}`}>{t(r.status === "final" ? "final" : "draft")}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7}>{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ from: f.from ?? undefined, to: f.to ?? undefined, van: f.van ?? undefined }} labels={{ next: t("next"), prev: t("prev"), page: t("page") }} />
    </>
  );
}
