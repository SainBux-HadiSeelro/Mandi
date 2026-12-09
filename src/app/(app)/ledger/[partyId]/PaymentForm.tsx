"use client";

import { useActionState, useEffect, useRef } from "react";
import { moneyVoucherAction } from "@/app/report-actions";

export function PaymentForm({ kind, partyId, today, cashAccounts, labels }: {
  kind: "REC" | "PAY"; partyId: number; today: string; cashAccounts: { value: number; label: string }[];
  labels: { title: string; date: string; amount: string; cash: string; narration: string; save: string; saved: string };
}) {
  const [state, action, pending] = useActionState(moneyVoucherAction, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="card">
      <h2 style={{ marginTop: 0 }}>{labels.title}</h2>
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {state?.ok && <div className="msg ok">{labels.saved}: <span dir="ltr">{state.data.voucher_no}</span></div>}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="party_id" value={partyId} />
      <div className="form-grid">
        <div className="field"><label>{labels.date}</label><input type="date" name="date" defaultValue={today} required /></div>
        <div className="field"><label>{labels.amount}</label><input name="amount" className="num" inputMode="decimal" required />
          {state && !state.ok && state.fieldErrors?.amount && <span className="err">{state.fieldErrors.amount}</span>}</div>
        <div className="field"><label>{labels.cash}</label>
          <select name="cash_account_id">{cashAccounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select></div>
        <div className="field"><label>{labels.narration}</label><input name="narration" /></div>
      </div>
      <div className="actions"><button type="submit" disabled={pending}>{labels.save}</button></div>
    </form>
  );
}
