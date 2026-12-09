"use client";

import type { Key } from "@/lib/i18n";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { journalAction } from "@/app/report-actions";

type Opt = { value: number; label: string; control?: boolean };
type Row = { account_id: string; party_id: string; debit: string; credit: string; description: string };
const blank = (): Row => ({ account_id: "", party_id: "", debit: "", credit: "", description: "" });

/** JV entry: save is disabled until debit = credit (spec 04 §4.9). */
export function JournalForm({ today, accounts, parties, L }: { today: string; accounts: Opt[]; parties: Opt[]; L: Record<Key, string> }) {
  const [date, setDate] = useState(today);
  const [narration, setNarration] = useState("");
  const [rows, setRows] = useState<Row[]>([blank(), blank()]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const cents = (v: string) => Math.round((Number(v) || 0) * 100);
  const dr = rows.reduce((s, r) => s + cents(r.debit), 0);
  const cr = rows.reduce((s, r) => s + cents(r.credit), 0);
  const upd = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const control = new Set(accounts.filter((a) => a.control).map((a) => String(a.value)));

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{L.journal}</h2>
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="form-grid">
        <div className="field"><label>{L.date}</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label>{L.narration}</label><input value={narration} onChange={(e) => setNarration(e.target.value)} /></div>
      </div>
      <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
        <table>
          <thead><tr><th>{L.account}</th><th>{L.party}</th><th className="num">{L.debit}</th><th className="num">{L.credit}</th><th>{L.description}</th><th></th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><select value={r.account_id} onChange={(e) => upd(i, { account_id: e.target.value })}><option value="">—</option>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select></td>
                <td><select value={r.party_id} disabled={!control.has(r.account_id)} onChange={(e) => upd(i, { party_id: e.target.value })}><option value="">—</option>{parties.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select></td>
                <td><input className="num" value={r.debit} onChange={(e) => upd(i, { debit: e.target.value, credit: e.target.value ? "" : r.credit })} style={{ width: 110 }} /></td>
                <td><input className="num" value={r.credit} onChange={(e) => upd(i, { credit: e.target.value, debit: e.target.value ? "" : r.debit })} style={{ width: 110 }} /></td>
                <td><input value={r.description} onChange={(e) => upd(i, { description: e.target.value })} /></td>
                <td><button type="button" className="link" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th colSpan={2}>{L.total} {dr !== cr && <span style={{ color: "var(--danger)" }}>· {L.difference} {((dr - cr) / 100).toFixed(2)}</span>}</th>
            <th className="num">{(dr / 100).toFixed(2)}</th><th className="num">{(cr / 100).toFixed(2)}</th><th colSpan={2}></th></tr></tfoot>
        </table>
      </div>
      <div className="actions">
        <button type="button" className="secondary" onClick={() => setRows((rs) => [...rs, blank()])}>+ {L.add_jv_line}</button>
        <button type="button" disabled={pending || dr === 0 || dr !== cr}
          onClick={() => start(async () => {
            const lines = rows.filter((r) => r.account_id && (r.debit || r.credit));
            const res = await journalAction({ date, narration, lines });
            if (res.ok) { setMsg({ ok: true, text: `${L.saved}: ${res.data.voucher_no}` }); setRows([blank(), blank()]); setNarration(""); router.refresh(); }
            else setMsg({ ok: false, text: res.error });
          })}>{L.save}</button>
      </div>
    </div>
  );
}
