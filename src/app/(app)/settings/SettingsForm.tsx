"use client";

import type { Key } from "@/lib/i18n";
import { useActionState } from "react";
import { settingsAction } from "@/app/report-actions";

export function SettingsForm({ values, L }: { values: Record<string, string | null>; L: Record<Key, string> }) {
  const [state, action, pending] = useActionState(settingsAction, null);
  const f = (name: string, label: string, type = "text") => (
    <div className="field"><label htmlFor={name}>{label}</label><input id={name} name={name} type={type} defaultValue={values[name] ?? ""} /></div>
  );
  return (
    <form action={action} className="card">
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {state?.ok && <div className="msg ok">{L.saved}</div>}
      <div className="form-grid">
        {f("firm_name_ur", `${L.firm_name} (اردو)`)}{f("firm_name_en", `${L.firm_name} (English)`)}
        {f("address_ur", `${L.address} (اردو)`)}{f("address_en", `${L.address} (English)`)}
        {f("bill_header", "Bill header")}{f("bill_footer", "Bill footer")}
        {f("locked_until", L.period_lock, "date")}
      </div>
      <div className="actions"><button type="submit" disabled={pending}>{L.save}</button></div>
    </form>
  );
}
