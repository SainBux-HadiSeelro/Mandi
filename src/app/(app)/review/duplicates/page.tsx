import Link from "next/link";
import { str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { pool } from "@/server/db";
import { getT } from "@/server/lang";
import { nearDuplicates, type MergeKind } from "@/server/review";
import { MergeRow } from "./MergeRow";

type SP = Promise<Record<string, string | string[] | undefined>>;
const KINDS: MergeKind[] = ["party", "area", "product"];

export default async function DuplicatesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const kind = (KINDS as string[]).includes(str(sp.kind) ?? "") ? (str(sp.kind) as MergeKind) : "party";
  const pairs = await nearDuplicates(pool(), kind);
  const L = labels(lang);
  return (
    <>
      <h1><Link href="/review">{t("review")}</Link> · {t("near_duplicates")}</h1>
      <div className="toolbar">
        {KINDS.map((k) => <Link key={k} className={`btn ${k === kind ? "" : "secondary"}`} href={`/review/duplicates?kind=${k}`}>{t(`kind_${k}`)}</Link>)}
      </div>
      <p className="muted">{t("merge_help")}</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("score")}</th><th>{t("keep")}</th><th>{t("keep")}</th><th></th></tr></thead>
          <tbody>
            {pairs.map((p) => <MergeRow key={`${p.a_id}-${p.b_id}`} kind={kind} pair={p} canMerge={can(user.role, "admin")} L={L} />)}
            {pairs.length === 0 && <tr><td colSpan={4}>{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
