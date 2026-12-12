"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormState } from "@/app/actions";
import { GRANTABLE, ROLES, roleDefaults, type Grantable, type Role } from "@/lib/permissions";

/** Permissions grouped the way the owner thinks about them. */
const GROUPS: { key: string; perms: Grantable[] }[] = [
  { key: "perm_group_summary", perms: ["summary.view", "summary.draft", "summary.finalize"] },
  { key: "perm_group_masters", perms: ["masters.view", "masters.add", "masters.edit", "accounts.edit"] },
  { key: "perm_group_money", perms: ["vouchers.write", "reports.all", "reports.bills", "reverse"] },
];

interface Props {
  values: { id?: number; username?: string; name?: string; role: Role; active: boolean; permissions: string[] | null };
  isNew: boolean;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  L: Record<string, string>;
}

export function UserForm({ values, isNew, action, L }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const router = useRouter();
  const [role, setRole] = useState<Role>(values.role);
  const [perms, setPerms] = useState<Set<string>>(
    () => new Set(values.permissions ?? roleDefaults(values.role)),
  );

  useEffect(() => {
    if (state?.ok) router.push("/settings/users");
  }, [state, router]);

  const errs = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const toggle = (p: string, on: boolean) =>
    setPerms((s) => {
      const n = new Set(s);
      if (on) n.add(p);
      else n.delete(p);
      return n;
    });
  const changeRole = (r: Role) => {
    setRole(r);
    if (r !== "admin") setPerms(new Set(roleDefaults(r)));
  };
  const isAdmin = role === "admin";

  return (
    <form action={formAction} className="card">
      {state && !state.ok && <div className="msg error">{state.error}</div>}
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="f_username">{L.username} *</label>
            <input id="f_username" name="username" defaultValue={values.username ?? ""} required dir="ltr" autoComplete="off" />
            {errs.username && <span className="err">{errs.username}</span>}
          </div>
          <div className="field">
            <label htmlFor="f_name">{L.name} *</label>
            <input id="f_name" name="name" defaultValue={values.name ?? ""} required autoComplete="off" />
            {errs.name && <span className="err">{errs.name}</span>}
          </div>
          <div className="field">
            <label htmlFor="f_role">{L.role} *</label>
            <select id="f_role" name="role" value={role} onChange={(e) => changeRole(e.target.value as Role)}>
              {ROLES.map((r) => <option key={r} value={r}>{L[`role_${r}`]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f_password">{isNew ? L.password : L.password_new}{isNew ? " *" : ""}</label>
            <input id="f_password" name="password" type="password" required={isNew} autoComplete="new-password" />
            {errs.password && <span className="err">{errs.password}</span>}
          </div>
          <div className="field check">
            <input id="f_active" type="checkbox" name="active" defaultChecked={values.active} />
            <label htmlFor="f_active">{L.active}</label>
          </div>
        </div>

        <h2 className="perm-title">{L.permissions}</h2>
        {isAdmin ? (
          <div className="msg ok">{L.owner_all}</div>
        ) : (
          <>
            <p className="muted">{L.permissions_hint}</p>
            <div className="toolbar">
              <button type="button" className="secondary" onClick={() => setPerms(new Set(GRANTABLE))}>{L.select_all}</button>
              <button type="button" className="secondary" onClick={() => setPerms(new Set())}>{L.select_none}</button>
            </div>
            <div className="perm-groups">
              {GROUPS.map((g) => (
                <div className="perm-group" key={g.key}>
                  <h3>{L[g.key]}</h3>
                  {g.perms.map((p) => (
                    <label className="perm" key={p}>
                      <input type="checkbox" name="perms" value={p} checked={perms.has(p)}
                        onChange={(e) => toggle(p, e.target.checked)} />
                      <span>{L[`perm_${p}`]}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="actions">
          <button type="submit" disabled={pending}>{L.save}</button>
          <a className="btn secondary" href="/settings/users">{L.cancel}</a>
        </div>
      </fieldset>
    </form>
  );
}
