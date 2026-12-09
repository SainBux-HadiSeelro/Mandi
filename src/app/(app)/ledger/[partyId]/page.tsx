import Link from "next/link";
import { notFound } from "next/navigation";
import { str } from "@/components/Pager";
import { ReportButtons } from "@/components/ReportButtons";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { pool, q } from "@/server/db";
import { getT } from "@/server/lang";
import { statement } from "@/server/statements";
import { PaymentForm } from "./PaymentForm";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

export default async function KhataPage({ params, searchParams }: { params: Promise<{ partyId: string }>; searchParams: SP }) {
  const user = await requireUser("reports.all");
  const { t } = await getT();
  const { partyId } = await params;
  const sp = await searchParams;
  const id = Number(partyId) || 0;
  const head = await q<{ is_customer: boolean; is_supplier: boolean }>("SELECT is_customer, is_supplier FROM parties WHERE id = $1", [id]);
  if (!head[0]) notFound();
  const kind = str(sp.kind) === "supplier" || (!head[0].is_customer && head[0].is_supplier) ? "supplier" : "customer";
  const from = str(sp.from) ?? null, to = str(sp.to) ?? null;
  const st = await statement(pool(), id, kind, from, to);
  if (!st) notFound();
  const cash = await q<{ value: number; label: string }>("SELECT id AS value, code || ' ' || name AS label FROM accounts WHERE is_cash AND active ORDER BY code");
  const canPay = can(user.role, "vouchers.write");
  const today = businessToday();
  const L = { date: t("date"), amount: t("amount"), cash: t("cash_account"), narration: t("narration"), save: t("save"), saved: t("saved") };

  return (
    <>
      <div className="toolbar">
        <h1 className="grow">{t("khata")} · {st.party.name}</h1>
        <div className="stat"><div className="label">{t("balance")}</div><div className="value num">{n(st.closing)}</div></div>
      </div>
      <form className="toolbar">
        {head[0].is_customer && head[0].is_supplier && (
          <div className="field"><label>{t("type")}</label>
            <select name="kind" defaultValue={kind}><option value="customer">{t("is_customer")}</option><option value="supplier">{t("is_supplier")}</option></select></div>
        )}
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={from ?? ""} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={to ?? ""} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
        <ReportButtons report="statement" params={{ party: String(id), kind, from: from ?? "", to: to ?? "" }}
          labels={{ view: t("print"), pdf: t("pdf"), whatsapp: t("whatsapp_send") }} />
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>{t("date")}</th><th>{t("voucher")}</th><th>{t("description")}</th><th className="num">{t("debit")}</th><th className="num">{t("credit")}</th><th className="num">{t("balance")}</th></tr></thead>
          <tbody>
            <tr><td></td><td colSpan={5}><b>{t("opening_balance")}</b></td><td className="num"><b>{n(st.opening)}</b></td></tr>
            {st.rows.map((r) => (
              <tr key={r.line_no}>
                <td className="num">{r.line_no}</td><td className="num">{r.date}</td><td dir="ltr">{r.voucher_no}</td><td style={{ whiteSpace: "normal" }}>{r.description}</td>
                <td className="num">{Number(r.debit) ? n(r.debit) : ""}</td><td className="num">{Number(r.credit) ? n(r.credit) : ""}</td><td className="num">{n(r.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th colSpan={4}>{t("closing_balance")}</th><th className="num">{n(st.totalDebit)}</th><th className="num">{n(st.totalCredit)}</th><th className="num">{n(st.closing)}</th></tr></tfoot>
        </table>
      </div>
      {canPay && (
        <div className="form-grid" style={{ marginTop: "1rem" }}>
          <PaymentForm kind="REC" partyId={id} today={today} cashAccounts={cash} labels={{ ...L, title: t("receive_payment") }} />
          <PaymentForm kind="PAY" partyId={id} today={today} cashAccounts={cash} labels={{ ...L, title: t("make_payment") }} />
        </div>
      )}
      <p><Link href={`/parties/${id}`}>{t("parties")} · {st.party.name}</Link></p>
    </>
  );
}
