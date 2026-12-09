import Link from "next/link";
import { Pager, pageOf, str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { pool } from "@/server/db";
import { getT } from "@/server/lang";
import { profitDiffs } from "@/server/review";
import { ProfitList } from "./ProfitList";

type SP = Promise<Record<string, string | string[] | undefined>>;
const SIZE = 100;
const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

export default async function ProfitReviewPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const f = { all: str(sp.all), min: str(sp.min) };
  const min = f.min && /^\d+(\.\d+)?$/.test(f.min) ? f.min : "0";
  const { rows, total } = await profitDiffs(pool(), { open: !f.all, minDiff: min, limit: SIZE + 1, offset: (page - 1) * SIZE });
  return (
    <>
      <h1><Link href="/review">{t("review")}</Link> · {t("profit_diffs")}</h1>
      <form className="toolbar">
        <div className="field"><label>{t("min_diff")}</label><input name="min" className="num" inputMode="decimal" defaultValue={f.min} style={{ width: 120 }} /></div>
        <div className="field check"><input type="checkbox" id="all" name="all" value="1" defaultChecked={!!f.all} /><label htmlFor="all">{t("show_all")}</label></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <p><b className="num">{n(total.n)}</b> · {t("difference")} <span className="num">{n(total.diff)}</span></p>
      <ProfitList rows={rows.slice(0, SIZE)} canWrite={can(user.role, "vouchers.write")} L={labels(lang)} />
      <Pager page={page} hasNext={rows.length > SIZE} params={f} labels={{ next: t("next"), prev: t("prev"), page: t("page") }} />
    </>
  );
}
