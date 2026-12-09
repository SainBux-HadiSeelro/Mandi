"use client";

import type { Key } from "@/lib/i18n";
import { useActionState, useEffect, useRef, useState } from "react";
import { moneyVoucherAction } from "@/app/report-actions";

type Opt = { value: number; label: string };

/** One row = one REC, PAY or EXP voucher (spec 04 §4.8). */
export function QuickEntry({ date, parties, expenseAccounts, cashAccounts, L }: {
  date: string; parties: Opt[]; expenseAccounts: Opt[]; cashAccounts: Opt[]; L: Record<Key, string>;
}) {
  const [state, action, pending] = useActionState(moneyVoucherAction, null);
  const [kind, setKind] = useState<"REC" | "PAY" | "EXP">("REC");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="card">
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {state?.ok && <div className="msg ok">{L.saved}: <span dir="ltr">{state.data.voucher_no}</span></div>}
      <input type="hidden" name="date" value={date} />
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <div className="field"><label>{L.type}</label>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as "REC")}>
            <option value="REC">{L.receipt}</option><option value="PAY">{L.payment}</option><option value="EXP">{L.expense}</option>
          </select></div>
        <div className="field grow"><label>{L.party_or_account}</label>
          {kind === "EXP" ? (
            <select name="expense_account_id" required>{expenseAccounts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          ) : (
            <select name="party_id" required><option value="">—</option>{parties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          )}</div>
        <div className="field"><label>{L.amount}</label><input name="amount" className="num" inputMode="decimal" required style={{ width: 120 }} /></div>
        <div className="field"><label>{L.cash_account}</label>
          <select name="cash_account_id">{cashAccounts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div className="field grow"><label>{L.narration}</label><input name="narration" /></div>
        <button type="submit" disabled={pending}>{L.save}</button>
      </div>
    </form>
  );
}
