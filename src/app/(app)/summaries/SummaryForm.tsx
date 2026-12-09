"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { computeSummary, type SummaryTotals } from "@/lib/rules";
import type { Key } from "@/lib/i18n";
import { ReportButtons } from "@/components/ReportButtons";
import { lineDefaultsAction, reverseSummaryAction, saveAndFinalizeAction, saveSummaryAction } from "@/app/summary-actions";

type Opt = { id: number; label: string };
type CustOpt = Opt & { area_id: number | null };

export interface Split { customer_id: number | null; qty: string; bata_no: string }
export interface Line {
  key: number; product_id: number | null; supplier_id: number | null; qty: string; unit_price: string; return_rate: string;
  local_freight: string; mazdoori: string; packing: string; incentive: string; splits: Split[]; showSplits?: boolean;
}
export interface Transfer { key: number; serial: string; from_party_id: number | null; qty: string; freight: string; return_amount: string }
export interface Header {
  id: number | null; summary_no: string | null; status: string; date: string; with_summary: boolean; to_area_id: number | null;
  customer_id: number | null; from_city: string; van_no: string; driver_name: string; driver_phone: string; arrival_date: string;
  arrival_time: string; day_part: string; comments: string; driver_freight: string; driver_freight_zero_reason: string;
  driver_payment: string; ontime_incentive: string; incentive_paid: string; incentive_received: string; van_expense: string;
  other_expense: string; other_income: string;
}

interface Props {
  initial: { header: Header; lines: Omit<Line, "key">[]; transfers: Omit<Transfer, "key">[] };
  areas: Opt[]; customers: CustOpt[]; suppliers: Opt[]; products: Opt[]; parties: Opt[];
  can: { draft: boolean; finalize: boolean; reverse: boolean };
  L: Record<Key, string>;
}

let keySeq = 1;
const blankLine = (): Line => ({
  key: keySeq++, product_id: null, supplier_id: null, qty: "", unit_price: "", return_rate: "", local_freight: "", mazdoori: "",
  packing: "", incentive: "", splits: [],
});
const blankTransfer = (): Transfer => ({ key: keySeq++, serial: "", from_party_id: null, qty: "", freight: "", return_amount: "" });

function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const fmt = (v: { toFixed(n: number): string } | undefined) =>
  v ? Number(v.toFixed(2)).toLocaleString("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : "";

/** Text input bound to a datalist; shows the label, stores the id. */
function Picker({ value, options, onPick, listId, disabled, cell, onKeyDown, placeholder, autoFocus }: {
  value: number | null; options: Opt[]; onPick: (id: number | null) => void; listId: string; disabled?: boolean;
  cell?: string; onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>; placeholder?: string; autoFocus?: boolean;
}) {
  const label = options.find((o) => o.id === value)?.label ?? "";
  const [text, setText] = useState(label);
  useEffect(() => setText(label), [label]);
  const resolve = (s: string) => {
    const t = s.trim();
    const hit = options.find((o) => o.label === t) ?? options.find((o) => o.label.split(" · ")[0] === t);
    if (hit) { setText(hit.label); if (hit.id !== value) onPick(hit.id); }
    else if (!t) { if (value !== null) onPick(null); }
    else setText(label);
  };
  return (
    <input
      list={listId} value={text} disabled={disabled} data-cell={cell} placeholder={placeholder} autoFocus={autoFocus}
      onChange={(e) => {
        setText(e.target.value);
        const hit = options.find((o) => o.label === e.target.value);
        if (hit && hit.id !== value) onPick(hit.id);
      }}
      onBlur={(e) => resolve(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") resolve((e.target as HTMLInputElement).value); onKeyDown?.(e); }}
      style={{ minWidth: 140 }}
    />
  );
}

const LINE_COLS = ["product_id", "supplier_id", "qty", "unit_price", "return_rate", "local_freight", "mazdoori", "packing"] as const;

export function SummaryForm({ initial, areas, customers, suppliers, products, parties, can, L }: Props) {
  const router = useRouter();
  const [h, setH] = useState<Header>(initial.header);
  const [lines, setLines] = useState<Line[]>(() =>
    initial.lines.length ? initial.lines.map((l) => ({ ...l, key: keySeq++ })) : [blankLine()],
  );
  const [transfers, setTransfers] = useState<Transfer[]>(() => initial.transfers.map((t) => ({ ...t, key: keySeq++ })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string; errors?: Record<string, string> } | null>(null);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const focusNext = useRef<string | null>(null);
  const gridRef = useRef<HTMLTableSectionElement>(null);

  const isFinal = h.status === "final";
  const readOnly = isFinal || !can.draft;
  const hasLines = lines.some((l) => l.product_id);

  useEffect(() => {
    if (focusNext.current && gridRef.current) {
      const el = gridRef.current.querySelector<HTMLInputElement>(`[data-cell="${focusNext.current}"]`);
      focusNext.current = null;
      el?.focus();
    }
  });

  const set = <K extends keyof Header>(k: K, v: Header[K]) => setH((x) => ({ ...x, [k]: v }));
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const fillDefaults = async (i: number, productId: number | null, supplierId: number | null) => {
    if (!h.to_area_id || !productId) return;
    const r = await lineDefaultsAction(h.to_area_id, productId, supplierId);
    if (r.ok) setLine(i, r.data);
  };

  const totals: SummaryTotals | null = useMemo(() => {
    try {
      return computeSummary(
        h,
        lines.filter((l) => l.product_id).map((l) => ({ ...l, supplier_id: l.supplier_id ?? 0, product_id: l.product_id ?? 0 })),
        transfers.map((t) => ({ party_id: t.from_party_id, freight: t.freight, return: t.return_amount })),
      );
    } catch {
      return null;
    }
  }, [h, lines, transfers]);
  const lineTotals = useMemo(() => {
    let k = 0;
    return lines.map((l) => (l.product_id ? totals?.lines[k++] : undefined));
  }, [lines, totals]);

  const onCellKey = (row: number, col: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (col < LINE_COLS.length - 1) {
      focusNext.current = `${row}-${col + 1}`;
      setLines((ls) => [...ls]);
    } else if (row < lines.length - 1) {
      focusNext.current = `${row + 1}-0`;
      setLines((ls) => [...ls]);
    } else {
      focusNext.current = `${row + 1}-0`;
      setLines((ls) => [...ls, blankLine()]);
    }
  };

  const payload = () => ({
    ...h,
    lines: lines.filter((l) => l.product_id || l.supplier_id || l.qty).map(({ key: _k, showSplits: _s, ...l }) => ({
      ...l, splits: l.splits.filter((s) => s.customer_id || s.qty),
    })),
    transfers: transfers.filter((t) => t.serial || t.qty || t.freight).map(({ key: _k, ...t }) => t),
  });

  const save = (finalize: boolean) =>
    start(async () => {
      setMsg(null);
      const r = finalize ? await saveAndFinalizeAction(payload()) : await saveSummaryAction(payload());
      if (!r.ok) {
        setMsg({ ok: false, text: r.error, errors: r.fieldErrors });
        return;
      }
      setMsg({ ok: true, text: finalize ? `${L.final}: ${"voucher_no" in r.data ? r.data.voucher_no : ""}` : L.saved });
      if (!h.id) router.replace(`/summaries/${r.data.id}`);
      else router.refresh();
      if (finalize) set("status", "final");
    });

  const reverse = () =>
    start(async () => {
      if (!h.id) return;
      const r = await reverseSummaryAction(h.id, reason);
      if (!r.ok) setMsg({ ok: false, text: r.error });
      else {
        setMsg({ ok: true, text: `${L.reversed}: ${r.data.voucher_no}` });
        set("status", "draft");
        router.refresh();
      }
    });

  const areaCustomers = customers.filter((c) => !h.to_area_id || c.area_id === h.to_area_id || c.id === h.customer_id);
  const money = (k: keyof Header, label: string) => (
    <div className="field" key={k}>
      <label>{label}</label>
      <input className="num" inputMode="decimal" value={String(h[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} />
      {msg?.errors?.[k] && <span className="err">{msg.errors[k]}</span>}
    </div>
  );

  return (
    <>
      {msg && (
        <div className={`msg ${msg.ok ? "ok" : "error"}`}>
          {msg.text}
          {msg.errors && Object.keys(msg.errors).length > 0 && (
            <ul style={{ margin: "0.25rem 0 0" }}>{Object.entries(msg.errors).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>
          )}
        </div>
      )}
      {isFinal && <div className="msg ok">{L.read_only_final}</div>}

      <datalist id="dl-products">{products.map((o) => <option key={o.id} value={o.label} />)}</datalist>
      <datalist id="dl-suppliers">{suppliers.map((o) => <option key={o.id} value={o.label} />)}</datalist>
      <datalist id="dl-customers">{areaCustomers.map((o) => <option key={o.id} value={o.label} />)}</datalist>
      <datalist id="dl-allcustomers">{customers.map((o) => <option key={o.id} value={o.label} />)}</datalist>
      <datalist id="dl-parties">{parties.map((o) => <option key={o.id} value={o.label} />)}</datalist>

      <fieldset disabled={readOnly || pending} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="card">
          <div className="form-grid">
            <div className="field">
              <label>{L.date}</label>
              <input type="date" value={h.date} onChange={(e) => {
                const date = e.target.value;
                setH((x) => ({ ...x, date, arrival_date: !x.arrival_date || x.arrival_date === addDays(x.date, 1) ? addDays(date, 1) : x.arrival_date }));
              }} />
            </div>
            <div className="field">
              <label>{L.area} *</label>
              <select value={h.to_area_id ?? ""} disabled={hasLines} onChange={(e) => set("to_area_id", e.target.value ? Number(e.target.value) : null)}>
                <option value="">—</option>
                {areas.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
              {msg?.errors?.to_area_id && <span className="err">{msg.errors.to_area_id}</span>}
            </div>
            <div className="field">
              <label>{L.customer} *</label>
              <Picker value={h.customer_id} options={areaCustomers} listId="dl-customers" onPick={(id) => set("customer_id", id)} />
              {msg?.errors?.customer_id && <span className="err">{msg.errors.customer_id}</span>}
            </div>
            <div className="field check">
              <input id="with_summary" type="checkbox" checked={h.with_summary} onChange={(e) => set("with_summary", e.target.checked)} />
              <label htmlFor="with_summary">{L.with_summary}</label>
            </div>
            <div className="field"><label>{L.from_city}</label><input value={h.from_city} onChange={(e) => set("from_city", e.target.value)} /></div>
            <div className="field"><label>{L.van_no}</label><input dir="ltr" value={h.van_no} onChange={(e) => set("van_no", e.target.value.toUpperCase())} /></div>
            <div className="field"><label>{L.driver_name}</label><input value={h.driver_name} onChange={(e) => set("driver_name", e.target.value)} /></div>
            <div className="field"><label>{L.driver_phone}</label><input className="num" type="tel" value={h.driver_phone} onChange={(e) => set("driver_phone", e.target.value)} /></div>
            <div className="field"><label>{L.arrival_date}</label><input type="date" value={h.arrival_date} onChange={(e) => set("arrival_date", e.target.value)} /></div>
            <div className="field"><label>{L.arrival_time}</label><input type="time" value={h.arrival_time} onChange={(e) => set("arrival_time", e.target.value)} /></div>
            <div className="field">
              <label>{L.day_part}</label>
              <select value={h.day_part} onChange={(e) => set("day_part", e.target.value)}>
                <option value="">—</option>
                {(["subah", "dopahar", "shaam", "raat"] as const).map((p) => <option key={p} value={p}>{L[p]}</option>)}
              </select>
            </div>
          </div>
        </div>

        <h2>{L.lines}</h2>
        <div className="table-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th>#</th><th>{L.product}</th><th>{L.supplier}</th><th className="num">{L.qty}</th><th className="num">{L.unit_price}</th>
                <th className="num">{L.return_rate}</th><th className="num">{L.local_freight}</th><th className="num">{L.mazdoori}</th>
                <th className="num">{L.packing}</th><th className="num">{L.net_price}</th><th className="num">{L.total}</th><th></th>
              </tr>
            </thead>
            <tbody ref={gridRef}>
              {lines.map((l, i) => {
                const lt = lineTotals[i];
                const num = (k: Exclude<(typeof LINE_COLS)[number], "product_id" | "supplier_id">, col: number) => (
                  <td><input className="num" inputMode="decimal" data-cell={`${i}-${col}`} value={l[k]} style={{ width: 80 }}
                    onChange={(e) => setLine(i, { [k]: e.target.value })} onKeyDown={onCellKey(i, col)} /></td>
                );
                return (
                  <FragmentRow key={l.key}>
                    <tr>
                      <td className="num">{i + 1}</td>
                      <td>
                        <Picker value={l.product_id} options={products} listId="dl-products" cell={`${i}-0`} onKeyDown={onCellKey(i, 0)}
                          onPick={(id) => { setLine(i, { product_id: id }); void fillDefaults(i, id, l.supplier_id); }} />
                      </td>
                      <td>
                        <Picker value={l.supplier_id} options={suppliers} listId="dl-suppliers" cell={`${i}-1`} onKeyDown={onCellKey(i, 1)}
                          onPick={(id) => { setLine(i, { supplier_id: id }); void fillDefaults(i, l.product_id, id); }} />
                      </td>
                      {num("qty", 2)}{num("unit_price", 3)}{num("return_rate", 4)}{num("local_freight", 5)}{num("mazdoori", 6)}{num("packing", 7)}
                      <td className="num">{fmt(lt?.net_price)}</td>
                      <td className="num">{fmt(lt?.line_total)}</td>
                      <td>
                        <button type="button" className="link" tabIndex={-1} onClick={() => setLine(i, { showSplits: !l.showSplits, splits: l.splits.length ? l.splits : [{ customer_id: null, qty: "", bata_no: "" }] })}>
                          {L.splits}{l.splits.filter((s) => s.customer_id).length ? ` (${l.splits.filter((s) => s.customer_id).length})` : ""}
                        </button>{" "}
                        <button type="button" className="link" tabIndex={-1} style={{ color: "var(--danger)" }}
                          onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blankLine()]))}>✕</button>
                      </td>
                    </tr>
                    {l.showSplits && (
                      <tr>
                        <td></td>
                        <td colSpan={11}>
                          {l.splits.map((s, k) => (
                            <div key={k} style={{ display: "flex", gap: "0.5rem", marginBottom: "0.25rem", alignItems: "center" }}>
                              <Picker value={s.customer_id} options={customers} listId="dl-allcustomers" placeholder={L.customer}
                                onPick={(id) => setLine(i, { splits: l.splits.map((x, m) => (m === k ? { ...x, customer_id: id } : x)) })} />
                              <input className="num" placeholder={L.qty} value={s.qty} style={{ width: 80 }}
                                onChange={(e) => setLine(i, { splits: l.splits.map((x, m) => (m === k ? { ...x, qty: e.target.value } : x)) })} />
                              <input placeholder={L.bata_no} value={s.bata_no} style={{ width: 90 }}
                                onChange={(e) => setLine(i, { splits: l.splits.map((x, m) => (m === k ? { ...x, bata_no: e.target.value } : x)) })} />
                              <button type="button" className="link" onClick={() => setLine(i, { splits: l.splits.filter((_, m) => m !== k) })}>✕</button>
                            </div>
                          ))}
                          <button type="button" className="link" onClick={() => setLine(i, { splits: [...l.splits, { customer_id: null, qty: "", bata_no: "" }] })}>+ {L.splits}</button>
                          {msg?.errors?.[`lines.${i}.splits`] && <span className="err"> {msg.errors[`lines.${i}.splits`]}</span>}
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
        {!readOnly && (
          <div className="actions" style={{ marginTop: "0.5rem" }}>
            <button type="button" className="secondary" onClick={() => setLines((ls) => [...ls, blankLine()])}>+ {L.add_line}</button>
          </div>
        )}

        <h2>{L.transfers}</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>{L.serial}</th><th>{L.from_party}</th><th className="num">{L.qty}</th><th className="num">{L.freight}</th><th className="num">{L.return_amount}</th><th></th></tr></thead>
            <tbody>
              {transfers.map((t, i) => {
                const upd = (patch: Partial<Transfer>) => setTransfers((ts) => ts.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <tr key={t.key}>
                    <td><input value={t.serial} onChange={(e) => upd({ serial: e.target.value })} style={{ width: 100 }} /></td>
                    <td><Picker value={t.from_party_id} options={parties} listId="dl-parties" onPick={(id) => upd({ from_party_id: id })} /></td>
                    <td><input className="num" value={t.qty} onChange={(e) => upd({ qty: e.target.value })} style={{ width: 80 }} /></td>
                    <td><input className="num" value={t.freight} onChange={(e) => upd({ freight: e.target.value })} style={{ width: 90 }} /></td>
                    <td><input className="num" value={t.return_amount} onChange={(e) => upd({ return_amount: e.target.value })} style={{ width: 90 }} /></td>
                    <td><button type="button" className="link" onClick={() => setTransfers((ts) => ts.filter((_, j) => j !== i))}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!readOnly && (
          <div className="actions" style={{ marginTop: "0.5rem" }}>
            <button type="button" className="secondary" onClick={() => setTransfers((ts) => [...ts, blankTransfer()])}>+ {L.transfers}</button>
          </div>
        )}

        <div className="card" style={{ marginTop: "1rem" }}>
          <div className="form-grid">
            {money("driver_freight", `${L.driver_freight} *`)}
            {(h.driver_freight === "" || Number(h.driver_freight) === 0) && (
              <div className="field">
                <label>{L.driver_freight_zero_reason}</label>
                <input value={h.driver_freight_zero_reason} onChange={(e) => set("driver_freight_zero_reason", e.target.value)} />
              </div>
            )}
            {money("driver_payment", L.driver_payment)}
            <div className="field">
              <label>{L.ontime_incentive}</label>
              <input className="num" inputMode="decimal" value={h.ontime_incentive}
                onChange={(e) => {
                  const v = e.target.value;
                  // On-time incentive 0 forces incentive paid to 0 (spec 2.3).
                  setH((x) => ({ ...x, ontime_incentive: v, incentive_paid: v !== "" && Number(v) === 0 ? "0" : x.incentive_paid }));
                }} />
            </div>
            {money("incentive_paid", L.incentive_paid)}
            {money("incentive_received", L.incentive_received)}
            {money("van_expense", L.van_expense)}
            {money("other_expense", L.other_expense)}
            {money("other_income", L.other_income)}
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>{L.comments}</label>
              <textarea rows={2} value={h.comments} onChange={(e) => set("comments", e.target.value)} />
            </div>
          </div>
        </div>
      </fieldset>

      <div className="cards">
        <div className="stat"><div className="label">{L.total_qty}</div><div className="value num">{fmt(totals?.total_qty)}</div></div>
        <div className="stat"><div className="label">{L.sale_total}</div><div className="value num">{fmt(totals?.sale_total)}</div></div>
        <div className="stat"><div className="label">{L.cost}</div><div className="value num">{fmt(totals?.cost_total)}</div></div>
        <div className="stat">
          <div className="label">{totals && totals.customer_net.isNegative() ? L.pay_to : L.credit_to_customer}</div>
          <div className="value num">{fmt(totals?.customer_net.abs())}</div>
        </div>
        <div className={`stat ${totals?.profit.isNegative() ? "alert" : ""}`}><div className="label">{L.profit}</div><div className="value num">{fmt(totals?.profit)}</div></div>
      </div>

      <div className="actions">
        {!isFinal && can.draft && <button type="button" disabled={pending} onClick={() => save(false)}>{L.save_draft}</button>}
        {!isFinal && can.finalize && <button type="button" className="secondary" disabled={pending} onClick={() => save(true)}>{L.finalize}</button>}
        {h.id && <ReportButtons report="waybill" params={{ id: String(h.id) }} labels={{ view: L.print, pdf: L.pdf, whatsapp: L.whatsapp_send }} />}
        {isFinal && can.reverse && (
          <span style={{ display: "inline-flex", gap: "0.5rem" }}>
            <input placeholder={L.reverse_reason} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button type="button" className="danger" disabled={pending || !reason.trim()} onClick={reverse}>{L.reverse}</button>
          </span>
        )}
      </div>
    </>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
