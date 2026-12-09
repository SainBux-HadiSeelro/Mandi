import { notFound } from "next/navigation";
import { str } from "@/components/Pager";
import { ReportButtons } from "@/components/ReportButtons";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: SP }) {
  const { report } = await params;
  if (!["mandi", "zamindar", "statement"].includes(report)) notFound();
  await requireUser(report === "statement" ? "reports.all" : "reports.bills");
  const { t } = await getT();
  const sp = await searchParams;
  const today = businessToday();
  const from = str(sp.from) ?? (report === "statement" ? "" : today);
  const to = str(sp.to) ?? (report === "statement" ? "" : today);
  const supplier = str(sp.supplier) ?? "";
  const party = str(sp.party) ?? "";
  const kind = str(sp.kind) ?? "customer";
  const suppliers = await q<{ id: number; name: string }>("SELECT id, name FROM parties WHERE is_supplier ORDER BY active DESC, name");
  const parties = report === "statement"
    ? await q<{ id: number; name: string }>(`SELECT id, name FROM parties WHERE ${kind === "supplier" ? "is_supplier" : "is_customer"} ORDER BY active DESC, name`)
    : [];
  const title = { mandi: t("mandi_copy"), zamindar: t("zamindar_copy"), statement: t("customer_statement") }[report as "mandi"];
  const ready = report === "mandi" || (report === "zamindar" && supplier) || (report === "statement" && party);
  const p: Record<string, string> = report === "statement" ? { party, kind, from, to } : { supplier, from, to };

  return (
    <>
      <h1>{title}</h1>
      <form className="toolbar">
        {report === "statement" ? (
          <>
            <div className="field"><label>{t("type")}</label>
              <select name="kind" defaultValue={kind}><option value="customer">{t("is_customer")}</option><option value="supplier">{t("is_supplier")}</option></select></div>
            <div className="field grow"><label>{t("name")}</label>
              <select name="party" defaultValue={party}><option value="">—</option>{parties.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          </>
        ) : (
          <div className="field grow"><label>{t("supplier")}</label>
            <select name="supplier" defaultValue={supplier}>
              {report === "mandi" ? <option value="">{t("all")}</option> : <option value="">—</option>}
              {suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select></div>
        )}
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={to} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {ready && <ReportButtons report={report} params={p} labels={{ view: t("view"), pdf: t("pdf"), whatsapp: t("whatsapp_send") }} />}
    </>
  );
}
