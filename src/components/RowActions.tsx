"use client";

import { useState, useTransition } from "react";
import { deleteMasterAction, setActiveAction } from "@/app/actions";

interface Props {
  table: string;
  id: number;
  active: boolean;
  labels: { activate: string; deactivate: string; delete: string };
}

/** Deactivate / activate / delete for a master row. Delete is refused by the server when the row has entries. */
export function RowActions({ table, id, active, labels }: Props) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
      <button
        type="button"
        className="link"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setActiveAction(table, id, !active);
            setErr(r.ok ? null : r.error);
          })
        }
      >
        {active ? labels.deactivate : labels.activate}
      </button>
      <button
        type="button"
        className="link"
        style={{ color: "var(--danger)" }}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteMasterAction(table, id);
            setErr(r.ok ? null : r.error);
          })
        }
      >
        {labels.delete}
      </button>
      {err && <span className="err" style={{ color: "var(--danger)", whiteSpace: "normal" }}>{err}</span>}
    </span>
  );
}
