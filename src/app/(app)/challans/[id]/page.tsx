import { notFound } from "next/navigation";
import { str } from "@/components/Pager";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { candidateSummaries, loadChallan } from "@/server/challans";
import { pool } from "@/server/db";
import { getT } from "@/server/lang";
import { ChallanForm, type ChallanFormHeader } from "../ChallanForm";

type SP = Promise<Record<string, string | string[] | undefined>>;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const m = (v: unknown) => (v === null || v === undefined || Number(v) === 0 ? "" : String(v).replace(/\.00$/, ""));

export default async function ChallanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const user = await requireUser("summary.view");
  const { lang, t } = await getT();
  const { id } = await params;
  const sp = await searchParams;
  const db = pool();
  let header: ChallanFormHeader;
  let selected: number[] = [];
  let voucherNo: string | null = null;
  if (id === "new") {
    header = {
      id: null, challan_no: null, status: "draft", date: str(sp.date) ?? businessToday(), van_no: str(sp.van) ?? "", driver_phone: "", remarks: "",
      driver_payment: "", driver_received: "", other_expense: "", van_mazdoori: "",
    };
  } else {
    const ch = await loadChallan(db, Number(id) || 0);
    if (!ch) notFound();
    const h = ch.header;
    header = {
      id: h.id, challan_no: h.challan_no, status: h.status, date: str(sp.date) ?? h.date, van_no: s(h.van_no), driver_phone: s(h.driver_phone),
      remarks: s(h.remarks), driver_payment: m(h.driver_payment), driver_received: m(h.driver_received), other_expense: m(h.other_expense), van_mazdoori: m(h.van_mazdoori),
    };
    selected = header.date === h.date ? ch.summaries.map((x) => x.id) : [];
    voucherNo = ch.voucher_no;
  }
  // A final challan shows only its own summaries; a draft shows everything it can still take.
  const candidates = header.status === "final"
    ? (await loadChallan(db, header.id!))!.summaries
    : await candidateSummaries(db, header.date, header.id ? null : header.van_no || null, header.id);

  return (
    <>
      <h1>
        {header.id ? `${t("challan")} ${header.challan_no}` : t("new_challan")}{" "}
        {header.id && <span className={`badge ${header.status === "final" ? "final" : "draft"}`}>{t(header.status === "final" ? "final" : "draft")}</span>}
        {voucherNo && <span className="muted" dir="ltr"> {voucherNo}</span>}
      </h1>
      <ChallanForm
        key={`${header.id}-${header.date}-${header.status}`}
        initial={header}
        candidates={candidates}
        selected={selected}
        can={{ draft: can(user.role, "summary.draft"), finalize: can(user.role, "summary.finalize"), reverse: can(user.role, "reverse") }}
        L={labels(lang)}
      />
    </>
  );
}
