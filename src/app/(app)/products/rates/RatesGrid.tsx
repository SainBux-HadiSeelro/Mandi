"use client";

import { useState, useTransition } from "react";
import { saveProductPricesAction, saveSupplierRatesAction } from "@/app/actions";

type Row = { product_id: number; product: string; a: string; b: string };

interface Props {
  mode: "area" | "supplier";
  ownerId: number;
  rows: Row[];
  labels: { product: string; a: string; b: string; save: string; saved: string };
  canSave: boolean;
}

/** Editable rate grid for one area (rate, incentive) or one supplier (local freight, mazdoori). */
export function RatesGrid({ mode, ownerId, rows: initial, labels, canSave }: Props) {
  const [rows, setRows] = useState(initial);
  const [dirty, setDirty] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const set = (i: number, k: "a" | "b", v: string) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    setDirty((d) => new Set(d).add(i));
  };

  const save = () =>
    start(async () => {
      const changed = [...dirty].map((i) => rows[i]!);
      const r =
        mode === "area"
          ? await saveProductPricesAction(changed.map((x) => ({ area_id: ownerId, product_id: x.product_id, rate: x.a, incentive: x.b })))
          : await saveSupplierRatesAction(changed.map((x) => ({ supplier_id: ownerId, product_id: x.product_id, local_freight: x.a, mazdoori: x.b })));
      if (r.ok) {
        setDirty(new Set());
        setMsg({ ok: true, text: `${labels.saved} (${r.data})` });
      } else setMsg({ ok: false, text: r.error });
    });

  return (
    <>
      {msg && <div className={`msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{labels.product}</th><th className="num">{labels.a}</th><th className="num">{labels.b}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.product_id}>
                <td>{r.product}</td>
                <td><input className="num" inputMode="decimal" value={r.a} disabled={!canSave} onChange={(e) => set(i, "a", e.target.value)} style={{ maxWidth: 120 }} /></td>
                <td><input className="num" inputMode="decimal" value={r.b} disabled={!canSave} onChange={(e) => set(i, "b", e.target.value)} style={{ maxWidth: 120 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canSave && (
        <div className="actions">
          <button type="button" onClick={save} disabled={pending || dirty.size === 0}>{labels.save}</button>
        </div>
      )}
    </>
  );
}
