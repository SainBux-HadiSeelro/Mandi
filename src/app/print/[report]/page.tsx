import { notFound, redirect } from "next/navigation";
import { can, type Permission } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { currentUser } from "@/server/auth";
import { pool } from "@/server/db";
import { getT } from "@/server/lang";
import { firm, isTableReport, mandiCopy, REPORTS, statementReport, tableReport, waybill, zamindarCopy, type ReportName } from "@/server/reports";
import { verifyShare } from "@/server/share";
import { PrintButton } from "../PrintButton";
import "../print.css";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number | null | undefined) =>
  v === null || v === undefined ? "" : Number(v).toLocaleString("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PrintPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: SP }) {
  const { report } = await params;
  if (!(report in REPORTS)) notFound();
  const name = report as ReportName;
  const sp = await searchParams;

  // Either a valid share token for this report, or a logged-in user with the permission.
  let p: Record<string, string>;
  let printedBy = "";
  const shared = await verifyShare(one(sp.token));
  if (shared && shared.r === name) {
    p = shared.p;
    printedBy = "WhatsApp link";
  } else {
    const user = await currentUser();
    if (!user) redirect("/login");
    if (!can(user.role, REPORTS[name].perm as Permission)) notFound();
    p = Object.fromEntries(REPORTS[name].params.map((k) => [k, one(sp[k])]));
    printedBy = user.name;
  }

  const { t } = await getT();
  const db = pool();
  const f = await firm(db);
  const printedAt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", dateStyle: "short", timeStyle: "short" }).format(new Date());
  const today = businessToday();

  const Head = ({ title }: { title: string }) => (
    <>
      <h1>{f.firm_name_ur}</h1>
      <div className="firm-sub">{f.firm_name_en}{f.address_ur ? ` · ${f.address_ur}` : ""}{f.bill_header ? ` · ${f.bill_header}` : ""}</div>
      <div className="title">{title}</div>
    </>
  );
  const Foot = () => (
    <div className="foot"><span>{f.bill_footer}</span><span>{printedBy} · {printedAt}</span></div>
  );

  let body: React.ReactNode;
  if (isTableReport(name)) {
    const r = await tableReport(db, name, p, today);
    if (!r) notFound();
    const cell = (v: string | number | null | undefined, num?: boolean) => (num ? n(v) : (v ?? ""));
    body = (
      <>
        <Head title={`${t(r.title)}${r.subtitle ? ` · ${r.subtitle}` : ""}`} />
        {r.meta.length > 0 && (
          <div className="meta">
            {r.meta.filter(([, v]) => v !== null && v !== "").map(([k, v]) => (
              <div key={k}>{t(k)}: <b className={typeof v === "number" || /^-?\d+(\.\d+)?$/.test(String(v)) ? "num" : ""}>{/^-?\d+(\.\d+)?$/.test(String(v)) ? n(v) : k === "status" ? t(v as "draft") : v}</b></div>
            ))}
          </div>
        )}
        {r.sections.map((sec, si) => (
          <div key={si}>
            {sec.heading && <div className="group">{t(sec.heading)}</div>}
            <table>
              <thead><tr>{sec.columns.map((c) => <th key={c.key} className={c.num ? "num" : ""}>{t(c.label)}</th>)}</tr></thead>
              <tbody>
                {sec.groups.map((g, gi) => [
                  g.title ? <tr key={`h${gi}`} className="sub"><td colSpan={sec.columns.length}>{g.title}</td></tr> : null,
                  ...g.rows.map((row, ri) => (
                    <tr key={`${gi}-${ri}`}>{sec.columns.map((c) => <td key={c.key} className={c.num ? "num" : ""} dir={c.ltr ? "ltr" : undefined}>{cell(row[c.key], c.num)}</td>)}</tr>
                  )),
                  g.total ? (
                    <tr key={`t${gi}`} className="sub">{sec.columns.map((c, ci) => <td key={c.key} className="num">{ci === 0 ? t("total") : g.total![c.key] !== undefined ? n(g.total![c.key]) : ""}</td>)}</tr>
                  ) : null,
                ])}
                {sec.groups.every((g) => g.rows.length === 0) && <tr><td colSpan={sec.columns.length}>{t("no_rows")}</td></tr>}
                {sec.total && (
                  <tr className="sub">{sec.columns.map((c, ci) => <td key={c.key} className="num">{ci === 0 ? t("grand_total") : sec.total![c.key] !== undefined ? n(sec.total![c.key]) : ""}</td>)}</tr>
                )}
              </tbody>
            </table>
          </div>
        ))}
        {r.words && <div className="words">{r.words}</div>}
        <Foot />
      </>
    );
  } else if (name === "waybill") {
    const w = await waybill(db, Number(p.id) || 0);
    if (!w) notFound();
    const s = w.s;
    body = (
      <>
        <Head title={`${t("waybill")} · ${s.summary_no}`} />
        <div className="meta">
          <div>{t("summary_no")}: <b dir="ltr">{s.summary_no}</b></div>
          <div>{t("date")}: <span className="num">{s.date}</span></div>
          <div>{t("area")}: {s.area}</div>
          <div>{t("customer")}: <b>{s.customer}</b></div>
          <div>{t("van_no")}: <span dir="ltr">{s.van_no}</span></div>
          <div>{t("driver_name")}: {s.driver_name} <span className="num">{s.driver_phone}</span></div>
          <div>{t("arrival_date")}: <span className="num">{s.arrival_date}</span> {String(s.arrival_time ?? "").slice(0, 5)} {s.day_part ? t(s.day_part as "subah") : ""}</div>
          {s.status !== "final" && <div><b>{t("draft")}</b></div>}
        </div>
        <table>
          <thead><tr><th>#</th><th>{t("product")}</th><th>{t("supplier")}</th><th className="num">{t("qty")}</th><th className="num">{t("net_price")}</th><th className="num">{t("total")}</th></tr></thead>
          <tbody>
            {w.lines.map((l, i) => (
              <tr key={i}><td className="num">{i + 1}</td><td>{l.product}</td><td>{l.supplier}</td><td className="num">{n(l.qty)}</td><td className="num">{n(l.net_price)}</td><td className="num">{n(l.line_total)}</td></tr>
            ))}
            <tr className="sub"><td colSpan={3}>{t("total")}</td><td className="num">{n(s.total_qty)}</td><td></td><td className="num">{n(s.sale_total)}</td></tr>
          </tbody>
        </table>
        <table className="totals">
          <tbody>
            <tr><td>{t("sale_total")}</td><td className="num">{n(s.sale_total)}</td></tr>
            <tr><td>{t("driver_freight")}</td><td className="num">{n(s.driver_freight)}</td></tr>
            {Number(s.incentive_paid) > 0 && <tr><td>{t("incentive_paid")}</td><td className="num">{n(s.incentive_paid)}</td></tr>}
            {Number(s.van_expense) > 0 && <tr><td>{t("van_expense")}</td><td className="num">{n(s.van_expense)}</td></tr>}
            {Number(s.other_expense) > 0 && <tr><td>{t("other_expense")}</td><td className="num">{n(s.other_expense)}</td></tr>}
            <tr><td>{t("customer_net")}</td><td className="num">{n(w.billNet)}</td></tr>
            <tr><td>{t("previous_balance")}</td><td className="num">{n(w.previous)}</td></tr>
            <tr><td><b>{t("new_balance")}</b></td><td className="num"><b>{n(w.newBalance)}</b></td></tr>
          </tbody>
        </table>
        {Number(s.ontime_incentive) > 0 && (
          <p>{t("ontime_note")}: <b className="num">{n(s.ontime_incentive)}</b> ({s.arrival_date} {String(s.arrival_time ?? "").slice(0, 5)})</p>
        )}
        <div className="words">{t("sale_total")}: {w.words}</div>
        <Foot />
      </>
    );
  } else if (name === "mandi") {
    const from = p.from || today, to = p.to || today;
    const groups = await mandiCopy(db, Number(p.supplier) || null, from, to);
    body = (
      <>
        <Head title={`${t("mandi_copy")} · ${from} — ${to}`} />
        {groups.map((g, gi) => (
          <div key={gi}>
            <div className="group">{t("supplier")}: {g.supplier}</div>
            <table>
              <thead><tr><th>{t("summary_no")}</th><th>{t("date")}</th><th>{t("customer")}</th><th>{t("area")}</th><th>{t("product")}</th><th className="num">{t("qty")}</th><th className="num">{t("mazdoori")}</th></tr></thead>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={i}><td dir="ltr">{r.summary_no}</td><td className="num">{r.date}</td><td>{r.customer}</td><td>{r.area}</td><td>{r.product}</td><td className="num">{n(r.qty)}</td><td className="num">{n(r.mazdoori)}</td></tr>
                ))}
                {g.byProduct.map(([prod, qty]) => (
                  <tr key={prod} className="sub"><td colSpan={5}>{t("total")} · {prod}</td><td className="num">{n(qty)}</td><td></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {groups.length === 0 && <p>{t("no_rows")}</p>}
        <Foot />
      </>
    );
  } else if (name === "zamindar") {
    const from = p.from || today, to = p.to || today;
    const z = await zamindarCopy(db, Number(p.supplier) || 0, from, to);
    if (!z.supplier) notFound();
    body = (
      <>
        <Head title={`${t("zamindar_copy")} · ${from} — ${to}`} />
        <div className="meta"><div>{t("supplier")}: <b>{z.supplier.name}</b></div></div>
        <table>
          <thead><tr><th>{t("product")}</th><th className="num">{t("qty")}</th><th className="num">{t("mazdoori")}</th></tr></thead>
          <tbody>
            {z.rows.map((r) => <tr key={r.product}><td>{r.product}</td><td className="num">{n(r.qty)}</td><td className="num">{n(r.amount)}</td></tr>)}
            <tr className="sub"><td colSpan={2}>{t("total")}</td><td className="num">{n(z.total)}</td></tr>
          </tbody>
        </table>
        <div className="words">{z.words}</div>
        <Foot />
      </>
    );
  } else {
    const kind = p.kind === "supplier" ? "supplier" : "customer";
    const st = await statementReport(db, Number(p.party) || 0, kind, p.from || null, p.to || null);
    if (!st) notFound();
    body = (
      <>
        <Head title={`${kind === "customer" ? t("customer_statement") : t("supplier_statement")}${st.from || st.to ? ` · ${st.from ?? ""} — ${st.to ?? ""}` : ""}`} />
        <div className="meta"><div>{t("name")}: <b>{st.party.name}</b></div><div>{t("area")}: {st.party.area}</div><div className="num">{st.party.mobile}</div></div>
        <table>
          <thead><tr><th>#</th><th>{t("date")}</th><th>{t("voucher")}</th><th>{t("description")}</th><th className="num">{t("debit")}</th><th className="num">{t("credit")}</th><th className="num">{t("balance")}</th></tr></thead>
          <tbody>
            <tr className="sub"><td></td><td colSpan={5}>{t("opening_balance")}</td><td className="num">{n(st.opening)}</td></tr>
            {st.rows.map((r) => (
              <tr key={r.line_no}><td className="num">{r.line_no}</td><td className="num">{r.date}</td><td dir="ltr">{r.voucher_no}</td><td>{r.description}</td><td className="num">{Number(r.debit) ? n(r.debit) : ""}</td><td className="num">{Number(r.credit) ? n(r.credit) : ""}</td><td className="num">{n(r.balance)}</td></tr>
            ))}
            <tr className="sub"><td colSpan={4}>{t("closing_balance")}</td><td className="num">{n(st.totalDebit)}</td><td className="num">{n(st.totalCredit)}</td><td className="num">{n(st.closing)}</td></tr>
          </tbody>
        </table>
        <div className="words">{t("balance")}: {st.words}</div>
        <Foot />
      </>
    );
  }

  return (
    <>
      <div className="print-bar"><PrintButton label={t("print")} /></div>
      <div className="sheet">{body}</div>
    </>
  );
}
