"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Key } from "@/lib/i18n";
import { reassign6450Action } from "@/app/review-actions";

type Opt = { value: number; label: string; control?: boolean };
export interface Row { entry_id: number; date: string; voucher_no: string; debit: string; credit: string; description: string | null; other: string | null; moved_to: string | null }

const fmt = (v: string) => (Number(v) ? Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 }) : "");

/** Tick old 6450 rows, pick the right account (and party), move them with JVs. */
export function Reassign({ rows, accounts, parties, canWrite, L }: { rows: Row[]; accounts: Opt[]; parties: Opt[]; canWrite: boolean; L: Record<Key, string> }) {
  const router = useRouter();
  const [ids, setIds] = useState<Set<number>>(new Set());
  const [account, setAccount] = useState("");
  const [party, setParty] = useState("");
  const [narration, setNarration] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const open = rows.filter((r) => !r.moved_to);
  const isControl = accounts.find((a) => String(a.value) === account)?.control ?? false;
  const sel = open.filter((r) => ids.has(r.entry_id));
  const net = sel.reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0);
  const toggle = (id: number, on: boolean) => { const n = new Set(ids); if (on) n.add(id); else n.delete(id); setIds(n); };
  return (
    <>
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr>
            <th>{canWrite && <input type="checkbox" checked={open.length > 0 && sel.length === open.length} onChange={(e) => setIds(e.target.checked ? new Set(open.map((r) => r.entry_id)) : new Set())} />}</th>
            <th>{L.date}</th><th>{L.voucher}</th><th>{L.description}</th><th className="num">{L.debit}</th><th className="num">{L.credit}</th><th>{L.other_side}</th><th>{L.moved_to}</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.entry_id}>
                <td>{canWrite && !r.moved_to && <input type="checkbox" checked={ids.has(r.entry_id)} onChange={(e) => toggle(r.entry_id, e.target.checked)} />}</td>
                <td className="num">{r.date}</td><td dir="ltr">{r.voucher_no}</td><td>{r.description}</td>
                <td className="num">{fmt(r.debit)}</td><td className="num">{fmt(r.credit)}</td><td>{r.other}</td><td>{r.moved_to}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8}>{L.no_rows}</td></tr>}
          </tbody>
        </table>
      </div>
      {canWrite && (
        <div className="card" style={{ marginTop: "0.75rem" }}>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <div className="field"><label>{L.selected}</label><b className="num">{sel.length} · {net.toLocaleString("en-PK", { maximumFractionDigits: 2 })}</b></div>
            <div className="field grow"><label>{L.move_to}</label>
              <select value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">—</option>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select></div>
            {isControl && (
              <div className="field grow"><label>{L.party}</label>
                <select value={party} onChange={(e) => setParty(e.target.value)}>
                  <option value="">—</option>{parties.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select></div>
            )}
            <div className="field grow"><label>{L.narration}</label><input value={narration} onChange={(e) => setNarration(e.target.value)} /></div>
            <button type="button" disabled={pending || sel.length === 0 || !account || (isControl && !party)}
              onClick={() => start(async () => {
                const r = await reassign6450Action({ entry_ids: sel.map((x) => x.entry_id), account_id: account, party_id: party, narration });
                if (r.ok) { setMsg({ ok: true, text: `${L.saved}: ${r.data.moved} · ${r.data.vouchers.join(", ")}` }); setIds(new Set()); router.refresh(); }
                else setMsg({ ok: false, text: r.error });
              })}>{L.move}</button>
          </div>
        </div>
      )}
    </>
  );
}
