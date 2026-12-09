import Link from "next/link";
import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number | null) => (v === null ? "" : Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }));

/**
 * Transfers across summaries (spec 04 §4.5). A transfer is entered in its
 * summary's transfers grid and posted with that summary's voucher, so this
 * screen finds and totals them; editing happens on the summary.
 */
export default async function TransfersPage({ searchParams }: { searchParams: SP }) {
  await requireUser("summary.view");
  const { t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const today = businessToday();
  const f = { from: str(sp.from) ?? `${today.slice(0, 8)}01`, to: str(sp.to) ?? today, party: str(sp.party) ?? "", serial: str(sp.serial) ?? "" };
  const where = `s.date BETWEEN $1 AND $2 AND ($3::text = '' OR fp.name ILIKE '%' || $3 || '%' OR c.name ILIKE '%' || $3 || '%')
                 AND ($4::text = '' OR tr.serial ILIKE '%' || $4 || '%')`;
  const p = [f.from, f.to, f.party, f.serial];
  const rows = await q<{ id: number; summary_id: number; summary_no: string; date: string; status: string; serial: string; from_party: string | null; customer: string; qty: string; freight: string; return_amount: string }>(
    `SELECT tr.id, s.id AS summary_id, s.summary_no, s.date, s.status, tr.serial, fp.name AS from_party, c.name AS customer, tr.qty, tr.freight, tr.return_amount
     FROM transfers tr JOIN summaries s ON s.id = tr.summary_id JOIN parties c ON c.id = s.customer_id LEFT JOIN parties fp ON fp.id = tr.from_party_id
     WHERE ${where} ORDER BY s.date DESC, tr.id DESC LIMIT $5 OFFSET $6`, [...p, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  const tot = (await q<{ qty: string; freight: string; ret: string }>(
    `SELECT COALESCE(sum(tr.qty),0) AS qty, COALESCE(sum(tr.freight),0) AS freight, COALESCE(sum(tr.return_amount),0) AS ret
     FROM transfers tr JOIN summaries s ON s.id = tr.summary_id JOIN parties c ON c.id = s.customer_id LEFT JOIN parties fp ON fp.id = tr.from_party_id
     WHERE ${where}`, p))[0]!;
  return (
    <>
      <h1>{t("transfers_list")}</h1>
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={f.from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={f.to} /></div>
        <div className="field grow"><label>{t("party")}</label><input name="party" defaultValue={f.party} /></div>
        <div className="field"><label>{t("serial")}</label><input name="serial" defaultValue={f.serial} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("to_summary")}</th><th>{t("date")}</th><th>{t("serial")}</th><th>{t("from_party")}</th><th>{t("customer")}</th><th className="num">{t("qty")}</th><th className="num">{t("freight")}</th><th className="num">{t("return_amount")}</th><th>{t("status")}</th></tr></thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id}>
                <td dir="ltr"><Link href={`/summaries/${r.summary_id}`}>{r.summary_no}</Link></td><td className="num">{r.date}</td><td>{r.serial}</td>
                <td>{r.from_party}</td><td>{r.customer}</td><td className="num">{n(r.qty)}</td><td className="num">{n(r.freight)}</td><td className="num">{n(r.return_amount)}</td>
                <td><span className={`badge ${r.status === "final" ? "final" : "draft"}`}>{t(r.status === "final" ? "final" : "draft")}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9}>{t("no_rows")}</td></tr>}
            <tr className="sub"><td colSpan={5}>{t("total")}</td><td className="num">{n(tot.qty)}</td><td className="num">{n(tot.freight)}</td><td className="num">{n(tot.ret)}</td><td></td></tr>
          </tbody>
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={f} labels={{ next: t("next"), prev: t("prev"), page: t("page") }} />
    </>
  );
}
