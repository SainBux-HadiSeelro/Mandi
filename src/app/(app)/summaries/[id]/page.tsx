import { notFound } from "next/navigation";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { pool, q } from "@/server/db";
import { getT } from "@/server/lang";
import { loadSummary } from "@/server/summaries";
import { SummaryForm, type Header } from "../SummaryForm";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** "0.00" → "" for empty-looking inputs; keeps real values. */
const m = (v: unknown) => (v === null || v === undefined || Number(v) === 0 ? "" : String(v).replace(/\.00$/, ""));

export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("summary.view");
  const { lang, t } = await getT();
  const { id } = await params;
  const isNew = id === "new";

  let initial: Parameters<typeof SummaryForm>[0]["initial"];
  if (isNew) {
    const today = businessToday();
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    initial = {
      header: {
        id: null, summary_no: null, status: "draft", date: today, with_summary: true, to_area_id: null, customer_id: null,
        from_city: "", van_no: "", driver_name: "", driver_phone: "", arrival_date: d.toISOString().slice(0, 10), arrival_time: "",
        day_part: "", comments: "", driver_freight: "", driver_freight_zero_reason: "", driver_payment: "", ontime_incentive: "",
        incentive_paid: "", incentive_received: "", van_expense: "", other_expense: "", other_income: "",
      },
      lines: [],
      transfers: [],
    };
  } else {
    const loaded = await loadSummary(pool(), Number(id) || 0);
    if (!loaded) notFound();
    const h = loaded.header;
    const header: Header = {
      id: h.id, summary_no: h.summary_no, status: h.status, date: h.date, with_summary: h.with_summary as boolean,
      to_area_id: h.to_area_id, customer_id: h.customer_id, from_city: s(h.from_city), van_no: s(h.van_no),
      driver_name: s(h.driver_name), driver_phone: s(h.driver_phone), arrival_date: s(h.arrival_date),
      arrival_time: s(h.arrival_time).slice(0, 5), day_part: s(h.day_part), comments: s(h.comments),
      driver_freight: h.status === "draft" && Number(h.driver_freight) === 0 && !h.driver_freight_zero_reason ? "" : s(h.driver_freight).replace(/\.00$/, ""),
      driver_freight_zero_reason: s(h.driver_freight_zero_reason), driver_payment: m(h.driver_payment),
      ontime_incentive: m(h.ontime_incentive), incentive_paid: m(h.incentive_paid), incentive_received: m(h.incentive_received),
      van_expense: m(h.van_expense), other_expense: m(h.other_expense), other_income: m(h.other_income),
    };
    initial = {
      header,
      lines: loaded.lines.map((l) => ({
        product_id: l.product_id, supplier_id: l.supplier_id, qty: m(l.qty), unit_price: m(l.unit_price),
        return_rate: m(l.return_rate), local_freight: m(l.local_freight), mazdoori: m(l.mazdoori), packing: m(l.packing),
        incentive: m(l.incentive), splits: l.splits.map((x) => ({ customer_id: x.customer_id, qty: m(x.qty), bata_no: s(x.bata_no) })),
      })),
      transfers: loaded.transfers.map((x) => ({
        serial: x.serial, from_party_id: x.from_party_id, qty: m(x.qty), freight: m(x.freight), return_amount: m(x.return_amount),
      })),
    };
  }

  const [areas, customers, suppliers, products, parties] = await Promise.all([
    q<{ id: number; label: string }>("SELECT id, name || COALESCE(' (' || code || ')', '') AS label FROM areas WHERE active OR id = $1 ORDER BY name", [initial.header.to_area_id ?? 0]),
    q<{ id: number; label: string; area_id: number | null }>(
      "SELECT id, COALESCE(code || ' · ', '') || name AS label, area_id FROM parties WHERE is_customer AND (active OR id = $1) ORDER BY name",
      [initial.header.customer_id ?? 0]),
    q<{ id: number; label: string }>("SELECT id, COALESCE(code || ' · ', '') || name AS label FROM parties WHERE is_supplier ORDER BY active DESC, name"),
    q<{ id: number; label: string }>("SELECT id, COALESCE(code || ' · ', '') || name_ur AS label FROM products ORDER BY active DESC, name_ur"),
    q<{ id: number; label: string }>("SELECT id, COALESCE(code || ' · ', '') || name AS label FROM parties ORDER BY active DESC, name"),
  ]);

  const status = initial.header.status;
  return (
    <>
      <h1>
        {isNew ? t("new_summary") : `${t("summaries")} ${initial.header.summary_no}`}{" "}
        {!isNew && <span className={`badge ${status}`}>{t(status === "final" ? "final" : "draft")}</span>}
      </h1>
      <SummaryForm
        initial={initial}
        areas={areas}
        customers={customers}
        suppliers={suppliers}
        products={products}
        parties={parties}
        can={{ draft: can(user.role, "summary.draft"), finalize: can(user.role, "summary.finalize"), reverse: can(user.role, "reverse") }}
        L={labels(lang)}
      />
    </>
  );
}
