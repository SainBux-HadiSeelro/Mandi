import { str } from "@/components/Pager";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { trialBalance } from "@/server/accounts-reports";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string) => (Number(v) ? Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }) : "");

export default async function TrialBalancePage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { t } = await getT();
  const asOf = str((await searchParams).asOf) ?? businessToday();
  const tb = await trialBalance(user, asOf);
  return (
    <>
      <form className="toolbar">
        <h1 className="grow">{t("trial_balance")}</h1>
        <div className="field"><label>{t("as_of")}</label><input type="date" name="asOf" defaultValue={asOf} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {tb.debit !== tb.credit && <div className="msg error">{t("difference")}: {tb.debit} / {tb.credit}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("code")}</th><th>{t("name")}</th><th className="num">{t("debit")}</th><th className="num">{t("credit")}</th></tr></thead>
          <tbody>{tb.rows.map((r) => <tr key={r.code}><td className="num">{r.code}</td><td>{r.name}</td><td className="num">{n(r.debit)}</td><td className="num">{n(r.credit)}</td></tr>)}</tbody>
          <tfoot><tr><th colSpan={2}>{t("total")}</th><th className="num">{n(tb.debit)}</th><th className="num">{n(tb.credit)}</th></tr></tfoot>
        </table>
      </div>
    </>
  );
}
