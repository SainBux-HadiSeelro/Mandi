"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { FormState } from "@/app/actions";

export interface FieldDef {
  name: string;
  label: string;
  kind?: "text" | "money" | "checkbox" | "select" | "password" | "tel";
  options?: { value: string | number; label: string }[];
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

interface Props {
  fields: FieldDef[];
  values: Record<string, unknown>;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  backHref: string;
  saveLabel: string;
  cancelLabel: string;
  savedLabel: string;
  readOnly?: boolean;
}

export function MasterForm({ fields, values, action, backHref, saveLabel, cancelLabel, savedLabel, readOnly }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const router = useRouter();

  useEffect(() => {
    if (state?.ok) router.push(backHref);
  }, [state, backHref, router]);

  const errs = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const v = (n: string) => {
    const x = values[n];
    return x === null || x === undefined ? "" : String(x);
  };

  return (
    <form action={formAction} className="card">
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {state?.ok && <div className="msg ok">{savedLabel}</div>}
      {values.id ? <input type="hidden" name="id" value={String(values.id)} /> : null}
      <fieldset disabled={readOnly || pending} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="form-grid">
          {fields.map((f) => {
            const id = `f_${f.name}`;
            if (f.kind === "checkbox") {
              return (
                <div className="field check" key={f.name}>
                  <input id={id} type="checkbox" name={f.name} defaultChecked={values[f.name] === true} disabled={f.disabled} />
                  <label htmlFor={id}>{f.label}</label>
                  {errs[f.name] && <span className="err">{errs[f.name]}</span>}
                </div>
              );
            }
            return (
              <div className="field" key={f.name}>
                <label htmlFor={id}>
                  {f.label}
                  {f.required ? " *" : ""}
                </label>
                {f.kind === "select" ? (
                  <select id={id} name={f.name} defaultValue={v(f.name)} required={f.required} disabled={f.disabled}>
                    {!f.required && <option value="">—</option>}
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    name={f.name}
                    type={f.kind === "password" ? "password" : f.kind === "tel" ? "tel" : "text"}
                    inputMode={f.kind === "money" ? "decimal" : f.kind === "tel" ? "tel" : undefined}
                    className={f.kind === "money" || f.kind === "tel" ? "num" : undefined}
                    defaultValue={f.kind === "password" ? "" : v(f.name)}
                    required={f.required}
                    disabled={f.disabled}
                    placeholder={f.placeholder}
                    autoComplete={f.kind === "password" ? "new-password" : "off"}
                  />
                )}
                {errs[f.name] && <span className="err">{errs[f.name]}</span>}
              </div>
            );
          })}
        </div>
        {!readOnly && (
          <div className="actions">
            <button type="submit" disabled={pending}>
              {saveLabel}
            </button>
            <a className="btn secondary" href={backHref}>
              {cancelLabel}
            </a>
          </div>
        )}
      </fieldset>
    </form>
  );
}
