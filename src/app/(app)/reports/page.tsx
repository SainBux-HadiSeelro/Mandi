import Link from "next/link";
import { requireUser } from "@/server/auth";
import { getT } from "@/server/lang";

export default async function ReportsPage() {
  await requireUser("reports.bills");
  const { t } = await getT();
  const list = [
    ["mandi", t("mandi_copy")],
    ["zamindar", t("zamindar_copy")],
    ["statement", `${t("customer_statement")} / ${t("supplier_statement")}`],
    ["receivables", t("receivables_by_area")],
    ["payables", t("payables_by_area")],
    ["register", t("summary_register")],
    ["unposted", t("unposted_summaries")],
    ["ratelist", t("rate_list")],
    ["labour", t("labour_transport")],
    ["bardana", t("bardana_balance")],
    ["trial-balance", t("trial_balance")],
    ["profit", t("profit_report")],
  ] as const;
  return (
    <>
      <h1>{t("reports")}</h1>
      <div className="card">
        <p className="muted">{t("waybill")}: {t("summaries")} → {t("print")}</p>
        <ul>{list.map(([k, label]) => <li key={k}><Link href={`/reports/${k}`}>{label}</Link></li>)}</ul>
      </div>
    </>
  );
}
