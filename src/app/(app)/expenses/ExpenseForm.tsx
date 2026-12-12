"use client";

import type { Key } from "@/lib/i18n";
import { useActionState, useEffect, useRef } from "react";
import { moneyVoucherAction } from "@/app/report-actions";
import { Icon } from "@/components/Icon";

type Opt = { value: number; label: string };

/** New expense = one EXP voucher: Dr the expense head, Cr cash or bank. */
export function ExpenseForm({ today, heads, cashAccounts, L }: { today: string; heads: Opt[]; cashAccounts: Opt[]; L: Record<Key, string> }) {
  const [state, action, pending] = useActionState(moneyVoucherAction, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="card">
      <h2 style={{ marginTop: 0 }}><Icon name="plus" />{L.new_expense}</h2>
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {state?.ok && <div className="msg ok">{L.saved}: <span dir="ltr">{state.data.voucher_no}</span></div>}
      <input type="hidden" name="kind" value="EXP" />
      <div className="form-grid">
        <div className="field"><label>{L.date}</label><input type="date" name="date" defaultValue={today} required /></div>
        <div className="field"><label>{L.expense_head}</label>
          <select name="expense_account_id" required><option value="">—</option>{heads.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div className="field"><label>{L.amount}</label><input name="amount" className="num" inputMode="decimal" required /></div>
        <div className="field"><label>{L.cash_account}</label>
          <select name="cash_account_id">{cashAccounts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div className="field" style={{ gridColumn: "1 / -1" }}><label>{L.narration}</label><input name="narration" /></div>
      </div>
      <div className="actions"><button type="submit" disabled={pending}><Icon name="save" />{L.save}</button></div>
    </form>
  );
}
