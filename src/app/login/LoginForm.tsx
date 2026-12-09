"use client";

import { useActionState } from "react";
import { loginAction } from "@/app/actions";

export function LoginForm({ labels }: { labels: Record<"username" | "password" | "login" | "invalid" | "locked", string> }) {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="card">
      {state?.error && <div className="msg error">{state.error === "locked" ? labels.locked : labels.invalid}</div>}
      <div className="field">
        <label htmlFor="username">{labels.username}</label>
        <input id="username" name="username" autoComplete="username" required autoFocus dir="ltr" />
      </div>
      <div className="field" style={{ marginTop: "0.75rem" }}>
        <label htmlFor="password">{labels.password}</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" />
      </div>
      <div className="actions">
        <button type="submit" disabled={pending}>{labels.login}</button>
      </div>
    </form>
  );
}
