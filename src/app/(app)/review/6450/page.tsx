import Link from "next/link";
import { Pager, pageOf, str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { pool, q } from "@/server/db";
import { getT } from "@/server/lang";
import { list6450 } from "@/server/review";
import { Reassign } from "./Reassign";

type SP = Promise<Record<string, string | string[] | undefined>>;
const SIZE = 100;
const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

export default async function Review6450Page({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const f = { from: str(sp.from), to: str(sp.to), text: str(sp.text), all: str(sp.all) };
  const { rows, total } = await list6450(pool(), { from: f.from, to: f.to, text: f.text, open: !f.all, limit: SIZE + 1, offset: (page - 1) * SIZE });
  const [accounts, parties] = await Promise.all([
    q<{ value: number; label: string; control: boolean }>("SELECT id AS value, code || ' ' || name AS label, is_control AS control FROM accounts WHERE active AND code NOT IN ('6450', '9990') ORDER BY (NOT is_cash), (type NOT IN (6, 8)), code"),
    q<{ value: number; label: string }>("SELECT id AS value, name AS label FROM parties WHERE active ORDER BY name"),
  ]);
  return (
    <>
      <h1><Link href="/review">{t("review")}</Link> · {t("review_6450")}</h1>
      <p className="muted">{t("review_6450_help")}</p>
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={f.from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={f.to} /></div>
        <div className="field grow"><label>{t("description")}</label><input name="text" defaultValue={f.text} /></div>
        <div className="field check"><input type="checkbox" id="all" name="all" value="1" defaultChecked={!!f.all} /><label htmlFor="all">{t("show_all")}</label></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <p><b className="num">{n(total.n)}</b> · {t("debit")} <span className="num">{n(total.debit)}</span> · {t("credit")} <span className="num">{n(total.credit)}</span></p>
      <Reassign rows={rows.slice(0, SIZE)} accounts={accounts} parties={parties} canWrite={can(user.role, "vouchers.write")} L={labels(lang)} />
      <Pager page={page} hasNext={rows.length > SIZE} params={f} labels={{ next: t("next"), prev: t("prev"), page: t("page") }} />
    </>
  );
}
