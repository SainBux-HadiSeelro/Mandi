"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Key } from "@/lib/i18n";
import { ReportButtons } from "@/components/ReportButtons";
import { deleteChallanAction, reverseChallanAction, saveAndFinalizeChallanAction, saveChallanAction } from "@/app/extra-actions";

export interface ChallanFormHeader {
  id: number | null; challan_no: string | null; status: string; date: string; van_no: string; driver_phone: string; remarks: string;
  driver_payment: string; driver_received: string; other_expense: string; van_mazdoori: string;
}
export interface Candidate { id: number; summary_no: string; customer: string; area: string; van_no: string | null; total_qty: string; driver_freight: string; profit: string; status: string }

const num = (v: string) => Number(String(v).replace(/,/g, "")) || 0;
const fmt = (v: number) => v.toLocaleString("en-PK", { maximumFractionDigits: 2 });

/** Challan entry (spec 04 §4.4): header, pick summaries of the date, live totals. */
export function ChallanForm({ initial, candidates, selected, can, L }: {
  initial: ChallanFormHeader; candidates: Candidate[]; selected: number[];
  can: { draft: boolean; finalize: boolean; reverse: boolean }; L: Record<Key, string>;
}) {
  const router = useRouter();
  const [h, setH] = useState(initial);
  const [ids, setIds] = useState<Set<number>>(new Set(selected));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const isFinal = h.status === "final";
  const ro = isFinal || !can.draft;

  const picked = candidates.filter((c) => ids.has(c.id));
  const totals = useMemo(() => {
    const qty = picked.reduce((s, c) => s + num(c.total_qty), 0);
    const freight = picked.reduce((s, c) => s + num(c.driver_freight), 0);
    const sp = picked.reduce((s, c) => s + num(c.profit), 0);
    const profit = sp + num(h.driver_received) - num(h.van_mazdoori) - num(h.driver_payment) - num(h.other_expense);
    return { qty, freight, profit };
  }, [picked, h]);

  const set = (k: keyof ChallanFormHeader) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setH({ ...h, [k]: e.target.value });
  const reload = (date: string, van: string) => {
    const qs = new URLSearchParams({ date, van });
    router.replace(`/challans/${h.id ?? "new"}?${qs}`);
  };
  const payload = () => ({ ...h, summary_ids: [...ids] });
  const after = (r: { ok: true; data: { id: number } } | { ok: false; error: string; fieldErrors?: Record<string, string> }, text: (d: { id: number }) => string) => {
    if (r.ok) {
      setErrs({});
      setMsg({ ok: true, text: text(r.data) });
      if (!h.id) router.replace(`/challans/${r.data.id}`);
      router.refresh();
    } else {
      setErrs(r.fieldErrors ?? {});
      setMsg({ ok: false, text: r.error });
    }
  };

  return (
    <div>
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="card">
        <div className="toolbar">
          <div className="field"><label>{L.date}</label>
            <input type="date" value={h.date} disabled={ro} onChange={(e) => { setH({ ...h, date: e.target.value }); setIds(new Set()); reload(e.target.value, h.van_no); }} />
            {errs.date && <span className="err">{errs.date}</span>}</div>
          <div className="field"><label>{L.van_no}</label>
            <input dir="ltr" value={h.van_no} disabled={ro} onChange={set("van_no")} onBlur={() => !h.id && reload(h.date, h.van_no)} /></div>
          <div className="field"><label>{L.driver_phone}</label><input dir="ltr" inputMode="tel" value={h.driver_phone} disabled={ro} onChange={set("driver_phone")} /></div>
          <div className="field grow"><label>{L.remarks}</label><input value={h.remarks} disabled={ro} onChange={set("remarks")} /></div>
        </div>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          {(["driver_payment", "driver_received", "van_mazdoori", "other_expense"] as const).map((k) => (
            <div className="field" key={k}><label>{L[k]}</label>
              <input className="num" inputMode="decimal" style={{ width: 120 }} value={h[k]} disabled={ro} onChange={set(k)} />
              {errs[k] && <span className="err">{errs[k]}</span>}</div>
          ))}
        </div>
      </div>

      <div className="card">
        <p className="muted">{L.pick_summaries}</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th></th><th>{L.summary_no}</th><th>{L.customer}</th><th>{L.area}</th><th>{L.van_no}</th><th className="num">{L.qty}</th><th className="num">{L.driver_freight}</th><th className="num">{L.profit}</th><th>{L.status}</th></tr></thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td><input type="checkbox" checked={ids.has(c.id)} disabled={ro}
                    onChange={(e) => { const n = new Set(ids); if (e.target.checked) n.add(c.id); else n.delete(c.id); setIds(n); }} /></td>
                  <td dir="ltr"><a href={`/summaries/${c.id}`}>{c.summary_no}</a></td><td>{c.customer}</td><td>{c.area}</td><td dir="ltr">{c.van_no}</td>
                  <td className="num">{fmt(num(c.total_qty))}</td><td className="num">{fmt(num(c.driver_freight))}</td><td className="num">{fmt(num(c.profit))}</td>
                  <td><span className={`badge ${c.status === "final" ? "final" : "draft"}`}>{L[c.status === "final" ? "final" : "draft"]}</span></td>
                </tr>
              ))}
              {candidates.length === 0 && <tr><td colSpan={9}>{L.no_rows}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="cards" style={{ marginTop: "0.75rem", marginBottom: 0 }}>
          <div className="card"><div className="muted">{L.summaries_count}</div><b className="num">{picked.length}</b></div>
          <div className="card"><div className="muted">{L.total_qty}</div><b className="num">{fmt(totals.qty)}</b></div>
          <div className="card"><div className="muted">{L.driver_freight}</div><b className="num">{fmt(totals.freight)}</b></div>
          <div className="card"><div className="muted">{L.challan_profit}</div><b className="num">{fmt(totals.profit)}</b></div>
        </div>
      </div>

      <div className="toolbar">
        {!ro && (
          <button type="button" disabled={pending} onClick={() => start(async () => after(await saveChallanAction(payload()), () => L.saved))}>{L.save_draft}</button>
        )}
        {!isFinal && can.finalize && (
          <button type="button" className="secondary" disabled={pending || ids.size === 0}
            onClick={() => start(async () => after(await saveAndFinalizeChallanAction(payload()), (d) => `${L.final}${"voucher_no" in d && d.voucher_no ? `: ${d.voucher_no}` : ""}`))}>
            {L.finalize}
          </button>
        )}
        {h.id && !isFinal && can.draft && (
          <button type="button" className="danger" disabled={pending}
            onClick={() => start(async () => { const r = await deleteChallanAction(h.id!); if (r.ok) router.replace("/challans"); else setMsg({ ok: false, text: r.error }); })}>
            {L.delete}
          </button>
        )}
        {h.id && <ReportButtons report="challan" params={{ id: String(h.id) }} labels={{ view: L.print, pdf: L.pdf, whatsapp: L.whatsapp_send }} />}
      </div>
      {isFinal && can.reverse && h.id && (
        <div className="toolbar">
          <input placeholder={L.reverse_reason} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" className="danger" disabled={pending || !reason.trim()}
            onClick={() => start(async () => {
              const r = await reverseChallanAction(h.id!, reason);
              if (r.ok) { setH({ ...h, status: "draft" }); setMsg({ ok: true, text: `${L.reversed}${r.data.voucher_no ? `: ${r.data.voucher_no}` : ""}` }); router.refresh(); }
              else setMsg({ ok: false, text: r.error });
            })}>{L.reverse}</button>
        </div>
      )}
    </div>
  );
}
