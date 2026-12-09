import { str } from "@/components/Pager";
import { ReportButtons } from "@/components/ReportButtons";
import { labels } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { requireUser } from "@/server/auth";
import { bardanaMoves } from "@/server/bardana";
import { pool, q } from "@/server/db";
import { getT } from "@/server/lang";
import { BardanaForm, CancelMove } from "./BardanaForm";

type SP = Promise<Record<string, string | string[] | undefined>>;
const n = (v: string | number | null) => (v === null ? "" : Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }));

/** Bardana (crates/sacks): new entry, moves in a date range, balances report. */
export default async function BardanaPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("summary.view");
  const { lang, t } = await getT();
  const sp = await searchParams;
  const today = businessToday();
  const from = str(sp.from) ?? `${today.slice(0, 8)}01`, to = str(sp.to) ?? today;
  const party = Number(str(sp.party)) || null;
  const [moves, parties, items] = await Promise.all([
    bardanaMoves(pool(), from, to, party),
    q<{ value: number; label: string }>("SELECT id AS value, name AS label FROM parties WHERE active ORDER BY name"),
    q<{ value: number; label: string }>("SELECT id AS value, name AS label FROM bardana_items WHERE active ORDER BY id"),
  ]);
  const L = labels(lang);
  return (
    <>
      <div className="toolbar">
        <h1 className="grow">{t("bardana")}</h1>
        <ReportButtons report="bardana" params={{ as_of: today }} labels={{ view: t("bardana_balance"), pdf: t("pdf"), whatsapp: t("whatsapp_send") }} />
      </div>
      {can(user.role, "summary.draft") && <BardanaForm date={today} parties={parties} items={items} canBill={can(user.role, "summary.finalize")} L={L} />}
      <form className="toolbar">
        <div className="field"><label>{t("date_from")}</label><input type="date" name="from" defaultValue={from} /></div>
        <div className="field"><label>{t("date_to")}</label><input type="date" name="to" defaultValue={to} /></div>
        <div className="field grow"><label>{t("party")}</label>
          <select name="party" defaultValue={party ?? ""}><option value="">{t("all")}</option>{parties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("move_no")}</th><th>{t("date")}</th><th>{t("party")}</th><th>{t("type")}</th><th>{t("items")}</th><th className="num">{t("amount")}</th><th>{t("voucher")}</th><th>{t("remarks")}</th><th></th></tr></thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id} style={m.status === "cancelled" ? { textDecoration: "line-through", opacity: 0.6 } : undefined}>
                <td dir="ltr">{m.move_no}</td><td className="num">{m.date}</td><td>{m.party}</td>
                <td>{t(m.direction === "out" ? "bardana_out" : "bardana_in")}</td><td>{m.items}</td>
                <td className="num">{Number(m.amount) ? n(m.amount) : ""}</td><td dir="ltr">{m.voucher_no}</td><td>{m.remarks}</td>
                <td>{m.status === "cancelled" ? t("cancelled") : can(user.role, "reverse") && <CancelMove id={m.id} L={L} />}</td>
              </tr>
            ))}
            {moves.length === 0 && <tr><td colSpan={9}>{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
