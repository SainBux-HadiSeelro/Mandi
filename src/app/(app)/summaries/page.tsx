import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one, q } from "@/server/db";
import { getT } from "@/server/lang";
import { areaOptions } from "@/server/lookups";
import { FinalizeDate } from "./FinalizeDate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number | null) => (v === null ? "" : Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }));

export default async function SummariesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("summary.view");
  const { t } = await getT();
  const sp = await searchParams;
  const bills = can(user, "reports.bills");
  const page = pageOf(sp);
  const f = { from: str(sp.from), to: str(sp.to), area: str(sp.area), customer: str(sp.customer), status: str(sp.status), van: str(sp.van) };

  const where: string[] = [];
  const p: unknown[] = [];
  const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace("?", `$${p.length}`)); };
  if (f.from) add("s.date >= ?", f.from);
  if (f.to) add("s.date <= ?", f.to);
  if (f.area) add("s.to_area_id = ?", Number(f.area));
  if (f.customer) add("c.name ILIKE ?", `%${f.customer}%`);
  if (f.status === "draft") where.push("s.status <> 'final'");
  if (f.status === "final") where.push("s.status = 'final'");
  if (f.van) add("s.van_no ILIKE ?", `%${f.van}%`);
  const W = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const totals = await one<{ n: number; qty: string; sale: string; profit: string }>(
    `SELECT count(*)::int AS n, COALESCE(sum(s.total_qty),0) AS qty, COALESCE(sum(s.sale_total),0) AS sale, COALESCE(sum(s.profit),0) AS profit
     FROM summaries s JOIN parties c ON c.id = s.customer_id ${W}`, p);
  const rows = await q<{
    id: number; summary_no: string; date: string; area: string; customer: string; van_no: string | null;
    total_qty: string; sale_total: string; profit: string; status: string;
  }>(
    `SELECT s.id, s.summary_no, s.date, a.name AS area, c.name AS customer, s.van_no, s.total_qty, s.sale_total, s.profit, s.status
     FROM summaries s JOIN parties c ON c.id = s.customer_id JOIN areas a ON a.id = s.to_area_id ${W}
     ORDER BY s.date DESC, s.id DESC LIMIT $${p.length + 1} OFFSET $${p.length + 2}`,
    [...p, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE],
  );
  const areas = await areaOptions();
  // PDF of the list: the filter's dates, or else the dates of the rows on this page.
  const shown = rows.slice(0, PAGE_SIZE);
  const pdfParams = new URLSearchParams({
    from: f.from || shown.at(-1)?.date || "", to: f.to || shown[0]?.date || "",
    area: f.area ?? "", status: f.status ?? "",
  }).toString();

  return (
    <>
      <div className="toolbar">
        <h1 className="grow">{t("summaries")}</h1>
        {can(user, "reports.all") && shown.length > 0 && (
          <a className="btn secondary" href={`/api/pdf/register?${pdfParams}`} download><Icon name="pdf" size={18} />{t("pdf")}</a>
        )}
        {can(user, "summary.draft") && <Link className="btn" href="/summaries/new"><Icon name="plus" />{t("new_summary")}</Link>}
      </div>
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={f.from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={f.to} /></div>
        <div className="field">
          <label>{t("area")}</label>
          <select name="area" defaultValue={f.area ?? ""}>
            <option value="">{t("all")}</option>
            {areas.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </div>
        <div className="field"><label>{t("customer")}</label><input name="customer" defaultValue={f.customer} /></div>
        <div className="field">
          <label>{t("status")}</label>
          <select name="status" defaultValue={f.status ?? ""}>
            <option value="">{t("all")}</option>
            <option value="draft">{t("draft")}</option>
            <option value="final">{t("final")}</option>
          </select>
        </div>
        <div className="field"><label>{t("van_no")}</label><input name="van" defaultValue={f.van} dir="ltr" /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {can(user, "summary.finalize") && f.from && f.from === f.to && (
        <div className="toolbar"><FinalizeDate date={f.from} label={t("finalize_date")} /></div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t("summary_no")}</th><th>{t("date")}</th><th>{t("area")}</th><th>{t("customer")}</th><th>{t("van_no")}</th>
              <th className="num">{t("qty")}</th><th className="num">{t("sale_total")}</th><th className="num">{t("profit")}</th><th>{t("status")}</th>{bills && <th>{t("pdf")}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id}>
                <td><Link href={`/summaries/${r.id}`} dir="ltr">{r.summary_no}</Link></td>
                <td className="num">{r.date}</td>
                <td>{r.area}</td>
                <td>{r.customer}</td>
                <td dir="ltr">{r.van_no}</td>
                <td className="num">{n(r.total_qty)}</td>
                <td className="num">{n(r.sale_total)}</td>
                <td className="num">{n(r.profit)}</td>
                <td><span className={`badge ${r.status}`}>{t(r.status === "final" ? "final" : "draft")}</span></td>
                {bills && <td><a href={`/api/pdf/waybill?id=${r.id}`} download title={`${t("pdf")} ${r.summary_no}`} aria-label={`${t("pdf")} ${r.summary_no}`}><Icon name="pdf" size={18} /></a></td>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={bills ? 10 : 9} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
          {totals && totals.n > 0 && (
            <tfoot>
              <tr>
                <th colSpan={5}>{t("total")} ({totals.n})</th>
                <th className="num">{n(totals.qty)}</th><th className="num">{n(totals.sale)}</th><th className="num">{n(totals.profit)}</th><th></th>{bills && <th></th>}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={f} labels={{ prev: t("prev"), next: t("next"), page: t("page") }} />
    </>
  );
}
