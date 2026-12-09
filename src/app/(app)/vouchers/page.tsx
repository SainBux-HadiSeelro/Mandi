import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import { JournalForm } from "./JournalForm";

type SP = Promise<Record<string, string | string[] | undefined>>;
const TYPES = ["SUM", "REC", "PAY", "EXP", "JV", "OB", "CHN", "TRF", "BRD"];

export default async function VouchersPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const f = { type: str(sp.type), from: str(sp.from), to: str(sp.to) };
  const rows = await q<{ id: number; voucher_no: string; type: string; date: string; narration: string | null; amount: string; reversed: boolean }>(
    `SELECT v.id, v.voucher_no, v.type, v.date, v.narration, (SELECT sum(debit) FROM ledger_entries WHERE voucher_id = v.id)::text AS amount,
       EXISTS (SELECT 1 FROM vouchers r WHERE r.reverses_id = v.id) AS reversed
     FROM vouchers v WHERE ($1::text IS NULL OR v.type = $1) AND ($2::date IS NULL OR v.date >= $2) AND ($3::date IS NULL OR v.date <= $3)
     ORDER BY v.date DESC, v.id DESC LIMIT $4 OFFSET $5`,
    [f.type ?? null, f.from ?? null, f.to ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  const canWrite = can(user.role, "vouchers.write");
  const [accounts, parties] = canWrite
    ? await Promise.all([
        q<{ value: number; label: string; control: boolean }>("SELECT id AS value, code || ' ' || name AS label, is_control AS control FROM accounts WHERE active ORDER BY code"),
        q<{ value: number; label: string }>("SELECT id AS value, name AS label FROM parties WHERE active ORDER BY name"),
      ])
    : [[], []];
  return (
    <>
      <h1>{t("vouchers")}</h1>
      {canWrite && <JournalForm today={businessToday()} accounts={accounts} parties={parties} L={labels(lang)} />}
      <form className="toolbar">
        <div className="field"><label>{t("type")}</label>
          <select name="type" defaultValue={f.type ?? ""}><option value="">{t("all")}</option>{TYPES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={f.from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={f.to} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("voucher")}</th><th>{t("type")}</th><th>{t("date")}</th><th>{t("narration")}</th><th className="num">{t("amount")}</th></tr></thead>
          <tbody>{rows.slice(0, PAGE_SIZE).map((r) => (
            <tr key={r.id} className={r.reversed ? "inactive" : ""}><td dir="ltr">{r.voucher_no}</td><td>{r.type}</td><td className="num">{r.date}</td>
              <td style={{ whiteSpace: "normal" }}>{r.narration}</td><td className="num">{Number(r.amount).toLocaleString("en-PK")}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={f} labels={{ prev: t("prev"), next: t("next"), page: t("page") }} />
    </>
  );
}
