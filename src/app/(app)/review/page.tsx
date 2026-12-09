import Link from "next/link";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/server/auth";
import { pool } from "@/server/db";
import { getT } from "@/server/lang";
import { reviewCounts } from "@/server/review";

const n = (v: string | number) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

/** Review screens after the migration (spec 04 §4.10). */
export default async function ReviewPage() {
  await requireUser("reports.all");
  const { t } = await getT();
  const c = await reviewCounts(pool());
  return (
    <>
      <h1>{t("review")}</h1>
      <div className="cards">
        <Link className="card tile-card" href="/review/6450" style={{ "--c": "#0891b2" } as React.CSSProperties}><span className="stat-icon"><Icon name="accounts" size={20} /></span><div className="muted">{t("review_6450")}</div><b className="num">{n(c.open6450)}</b> {t("remaining")} · <span className="num">{n(c.amount6450)}</span></Link>
        <Link className="card tile-card" href="/review/duplicates?kind=party" style={{ "--c": "#db2777" } as React.CSSProperties}><span className="stat-icon"><Icon name="search" size={20} /></span><div className="muted">{t("near_duplicates")}</div><b>{t("kind_party")} · {t("kind_area")} · {t("kind_product")}</b></Link>
        <Link className="card tile-card" href="/review/profit" style={{ "--c": "#16a34a" } as React.CSSProperties}><span className="stat-icon"><Icon name="profit" size={20} /></span><div className="muted">{t("profit_diffs")}</div><b className="num">{n(c.profit)}</b> {t("remaining")}</Link>
      </div>
    </>
  );
}
