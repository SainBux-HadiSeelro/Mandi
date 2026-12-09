"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Key } from "@/lib/i18n";
import { cancelBardanaAction, saveBardanaAction } from "@/app/extra-actions";

type Opt = { value: number; label: string };
interface Line { key: number; item_id: string; qty: string; rate: string }
let seq = 1;
const blank = (): Line => ({ key: seq++, item_id: "", qty: "", rate: "" });

/** One bardana move: party, out/in, item lines. A rate bills the party (BRD voucher). */
export function BardanaForm({ date, parties, items, canBill, L }: { date: string; parties: Opt[]; items: Opt[]; canBill: boolean; L: Record<Key, string> }) {
  const router = useRouter();
  const [h, setH] = useState({ date, party_id: "", direction: "out", remarks: "" });
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const setLine = (k: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const amount = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const save = () => start(async () => {
    const r = await saveBardanaAction({ ...h, lines: lines.filter((l) => l.item_id || l.qty).map(({ item_id, qty, rate }) => ({ item_id, qty, rate })) });
    if (r.ok) {
      setMsg({ ok: true, text: `${L.saved}: ${r.data.move_no}${r.data.voucher_no ? ` · ${r.data.voucher_no}` : ""}` });
      setLines([blank()]);
      setH({ ...h, party_id: "", remarks: "" });
      router.refresh();
    } else setMsg({ ok: false, text: r.error + (r.fieldErrors ? ` ${Object.values(r.fieldErrors).join("; ")}` : "") });
  });
  return (
    <div className="card">
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="toolbar">
        <div className="field"><label>{L.date}</label><input type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} /></div>
        <div className="field grow"><label>{L.party}</label>
          <select value={h.party_id} onChange={(e) => setH({ ...h, party_id: e.target.value })}>
            <option value="">—</option>{parties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></div>
        <div className="field"><label>{L.type}</label>
          <select value={h.direction} onChange={(e) => setH({ ...h, direction: e.target.value })}>
            <option value="out">{L.bardana_out}</option><option value="in">{L.bardana_in}</option>
          </select></div>
        <div className="field grow"><label>{L.remarks}</label><input value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} /></div>
      </div>
      <table>
        <thead><tr><th>{L.bardana_item}</th><th className="num">{L.qty}</th>{canBill && <th className="num">{L.rate}</th>}<th></th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td><select value={l.item_id} onChange={(e) => setLine(l.key, { item_id: e.target.value })}>
                <option value="">—</option>{items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></td>
              <td><input className="num" inputMode="decimal" style={{ width: 90 }} value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} /></td>
              {canBill && <td><input className="num" inputMode="decimal" style={{ width: 90 }} value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} /></td>}
              <td><button type="button" className="link" onClick={() => setLines(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [blank()])}>{L.remove}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="toolbar" style={{ marginTop: "0.5rem", marginBottom: 0 }}>
        <button type="button" className="secondary" onClick={() => setLines([...lines, blank()])}>{L.add_line}</button>
        {canBill && <span className="muted">{L.bill_note}{amount > 0 ? `: ${amount.toLocaleString("en-PK")}` : ""}</span>}
        <span className="grow" />
        <button type="button" disabled={pending} onClick={save}>{L.save}</button>
      </div>
    </div>
  );
}

export function CancelMove({ id, L }: { id: number; L: Record<Key, string> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <span style={{ display: "inline-flex", gap: "0.25rem" }}>
      <input placeholder={L.reverse_reason} value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: 120 }} />
      <button type="button" className="link" disabled={pending || !reason.trim()}
        onClick={() => start(async () => { const r = await cancelBardanaAction(id, reason); if (r.ok) router.refresh(); else setErr(r.error); })}>{L.cancel_move}</button>
      {err && <span style={{ color: "var(--danger)" }}>{err}</span>}
    </span>
  );
}
