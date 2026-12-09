"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Key } from "@/lib/i18n";
import { mergeAction } from "@/app/review-actions";

export interface Pair { a_id: number; a_name: string; a_info: string; a_count: number; b_id: number; b_name: string; b_info: string; b_count: number; score: number }

/** One near-duplicate pair: pick which to keep, merge the other into it (Admin). */
export function MergeRow({ kind, pair, canMerge, L }: { kind: string; pair: Pair; canMerge: boolean; L: Record<Key, string> }) {
  const router = useRouter();
  const [keep, setKeep] = useState<"a" | "b">(pair.b_count > pair.a_count ? "b" : "a");
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const name = `keep-${pair.a_id}-${pair.b_id}`;
  return (
    <tr style={state?.ok ? { opacity: 0.5 } : undefined}>
      <td className="num">{Math.round(pair.score * 100)}%</td>
      {(["a", "b"] as const).map((side) => (
        <td key={side} onClick={() => canMerge && setKeep(side)} style={{ cursor: canMerge ? "pointer" : undefined }}>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            {canMerge && <input type="radio" name={name} checked={keep === side} onChange={() => setKeep(side)} aria-label={L.keep} style={{ width: "auto", flex: "none" }} />}
            <strong>{side === "a" ? pair.a_name : pair.b_name}</strong>
          </div>
          <div className="muted">{side === "a" ? pair.a_info : pair.b_info}</div>
        </td>
      ))}
      <td>
        {canMerge && !state?.ok && (
          <button type="button" className="secondary" disabled={pending}
            onClick={() => start(async () => {
              const into = keep === "a" ? pair.a_id : pair.b_id, from = keep === "a" ? pair.b_id : pair.a_id;
              const r = await mergeAction({ kind, from_id: from, into_id: into });
              if (r.ok) { setState({ ok: true, text: `${L.merged}${r.data.voucher_no ? ` · ${r.data.voucher_no}` : ""}` }); router.refresh(); }
              else setState({ ok: false, text: r.error });
            })}>{L.merge}</button>
        )}
        {state && <div style={{ color: state.ok ? "var(--ok)" : "var(--danger)" }}>{state.text}</div>}
      </td>
    </tr>
  );
}
