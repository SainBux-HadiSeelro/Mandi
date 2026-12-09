import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { requireUser } from "@/server/auth";
import { getT } from "@/server/lang";

export default async function ReportsPage() {
  await requireUser("reports.bills");
  const { t } = await getT();
  const list: [string, string, IconName, string][] = [
    ["mandi", t("mandi_copy"), "summary", "#2563eb"],
    ["zamindar", t("zamindar_copy"), "products", "#16a34a"],
    ["statement", `${t("customer_statement")} / ${t("supplier_statement")}`, "accounts", "#4f46e5"],
    ["receivables", t("receivables_by_area"), "receivable", "#0891b2"],
    ["payables", t("payables_by_area"), "payable", "#db2777"],
    ["register", t("summary_register"), "vouchers", "#0f766e"],
    ["unposted", t("unposted_summaries"), "draft", "#d97706"],
    ["ratelist", t("rate_list"), "rates", "#ea580c"],
    ["labour", t("labour_transport"), "challan", "#7c3aed"],
    ["bardana", t("bardana_balance"), "bardana", "#a16207"],
    ["trial-balance", t("trial_balance"), "cashbook", "#059669"],
    ["profit", t("profit_report"), "profit", "#dc2626"],
  ];
  return (
    <>
      <h1>{t("reports")}</h1>
      <div className="card">
        <p className="muted">{t("waybill")}: {t("summaries")} → {t("print")}</p>
        <div className="tiles">
          {list.map(([k, label, icon, color]) => (
            <Link key={k} className="tile" href={`/reports/${k}`} style={{ "--c": color } as React.CSSProperties}>
              <span className="stat-icon"><Icon name={icon} size={20} /></span>{label}
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
