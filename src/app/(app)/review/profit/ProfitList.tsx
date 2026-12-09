"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Key } from "@/lib/i18n";
import { markProfitAction } from "@/app/review-actions";

export interface PRow { id: number; summary_no: string; date: string; customer: string; legacy_profit: string; profit: string; diff: string; note: string | null; reviewed: boolean }
const fmt = (v: string) => Number(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });

export function ProfitList({ rows, canWrite, L }: { rows: PRow[]; canWrite: boolean; L: Record<Key, string> }) {
  const router = useRouter();
  const [ids, setIds] = useState<Set<number>>(new Set());
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const open = rows.filter((r) => !r.reviewed);
  return (
    <>
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr>
            <th>{canWrite && <input type="checkbox" checked={open.length > 0 && ids.size === open.length} onChange={(e) => setIds(e.target.checked ? new Set(open.map((r) => r.id)) : new Set())} />}</th>
            <th>{L.summary_no}</th><th>{L.date}</th><th>{L.customer}</th><th className="num">{L.old_profit}</th><th className="num">{L.new_profit}</th><th className="num">{L.difference}</th><th>{L.checked}</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{canWrite && !r.reviewed && <input type="checkbox" checked={ids.has(r.id)} onChange={(e) => { const n = new Set(ids); if (e.target.checked) n.add(r.id); else n.delete(r.id); setIds(n); }} />}</td>
                <td dir="ltr"><a href={`/summaries/${r.id}`}>{r.summary_no}</a></td><td className="num">{r.date}</td><td>{r.customer}</td>
                <td className="num">{fmt(r.legacy_profit)}</td><td className="num">{fmt(r.profit)}</td><td className="num">{fmt(r.diff)}</td>
                <td>{r.reviewed ? `✓ ${r.note ?? ""}` : ""}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8}>{L.no_rows}</td></tr>}
          </tbody>
        </table>
      </div>
      {canWrite && (
        <div className="toolbar" style={{ marginTop: "0.75rem" }}>
          <span className="num">{L.selected}: {ids.size}</span>
          <input className="grow" placeholder={L.comments} value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" disabled={pending || ids.size === 0}
            onClick={() => start(async () => {
              const r = await markProfitAction({ summary_ids: [...ids], note });
              if (r.ok) { setMsg({ ok: true, text: `${L.saved}: ${r.data.marked}` }); setIds(new Set()); router.refresh(); }
              else setMsg({ ok: false, text: r.error });
            })}>{L.mark_checked}</button>
        </div>
      )}
    </>
  );
}
