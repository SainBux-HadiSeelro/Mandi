import { notFound } from "next/navigation";
import { str } from "@/components/Pager";
import { ReportButtons } from "@/components/ReportButtons";
import type { Key } from "@/lib/i18n";
import type { Permission } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import { REPORTS } from "@/server/reports";

type SP = Promise<Record<string, string | string[] | undefined>>;

const TITLES: Record<string, Key> = {
  mandi: "mandi_copy", zamindar: "zamindar_copy", statement: "customer_statement", receivables: "receivables_by_area",
  payables: "payables_by_area", register: "summary_register", ratelist: "rate_list", unposted: "unposted_summaries",
  labour: "labour_transport", bardana: "bardana_balance",
};

export default async function ReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: SP }) {
  const { report } = await params;
  if (!(report in TITLES)) notFound();
  const def = REPORTS[report as keyof typeof REPORTS];
  await requireUser(def.perm as Permission);
  const { t } = await getT();
  const sp = await searchParams;
  const today = businessToday();
  const has = (k: string) => (def.params as readonly string[]).includes(k);
  const v = (k: string, dflt = "") => str(sp[k]) ?? dflt;
  const datesDefault = report === "statement" || report === "unposted" ? "" : today;
  const p: Record<string, string> = Object.fromEntries((def.params as readonly string[]).map((k) => [k, v(k, ["from", "to", "as_of"].includes(k) ? (k === "to" && report === "unposted" ? today : datesDefault) : k === "kind" ? "customer" : "")]));

  const kind = p.kind ?? "customer";
  const [suppliers, parties, areas, regions, customers] = await Promise.all([
    has("supplier") ? q<{ id: number; name: string }>("SELECT id, name FROM parties WHERE is_supplier ORDER BY active DESC, name") : [],
    has("party") ? q<{ id: number; name: string }>(`SELECT id, name FROM parties WHERE ${kind === "supplier" ? "is_supplier" : "is_customer"} ORDER BY active DESC, name`) : [],
    has("area") ? q<{ id: number; name: string }>("SELECT id, name FROM areas ORDER BY active DESC, name") : [],
    has("region") ? q<{ id: number; name: string }>("SELECT id, name FROM regions ORDER BY name") : [],
    has("customer") ? q<{ id: number; name: string }>("SELECT id, name FROM parties WHERE is_customer ORDER BY active DESC, name") : [],
  ]);
  const ready =
    (report !== "zamindar" || p.supplier) && (report !== "statement" || p.party) && (report !== "ratelist" || p.area);
  const select = (name: string, label: Key, opts: { id: number; name: string }[], allLabel: string | null) => (
    <div className="field grow"><label>{t(label)}</label>
      <select name={name} defaultValue={p[name]}>
        <option value="">{allLabel ?? "—"}</option>
        {opts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></div>
  );

  return (
    <>
      <h1>{t(TITLES[report]!)}</h1>
      <form className="toolbar">
        {has("kind") && (
          <div className="field"><label>{t("type")}</label>
            <select name="kind" defaultValue={kind}><option value="customer">{t("is_customer")}</option><option value="supplier">{t("is_supplier")}</option></select></div>
        )}
        {has("party") && select("party", "name", parties, null)}
        {has("supplier") && select("supplier", "supplier", suppliers, report === "mandi" ? t("all") : null)}
        {has("region") && select("region", "region", regions, t("all"))}
        {has("area") && select("area", "area", areas, report === "ratelist" ? null : t("all"))}
        {has("customer") && select("customer", "customer", customers, t("all"))}
        {has("status") && (
          <div className="field"><label>{t("status")}</label>
            <select name="status" defaultValue={p.status}><option value="">{t("all")}</option><option value="draft">{t("draft")}</option><option value="final">{t("final")}</option></select></div>
        )}
        {has("as_of") && <div className="field"><label>{t("as_of")}</label><input type="date" name="as_of" defaultValue={p.as_of} /></div>}
        {has("from") && <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={p.from} /></div>}
        {has("to") && <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={p.to} /></div>}
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {ready && <ReportButtons report={report} params={p} labels={{ view: t("view"), pdf: t("pdf"), whatsapp: t("whatsapp_send") }} />}
    </>
  );
}
