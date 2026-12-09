"use client";

import { useState, useTransition } from "react";
import { finalizeDateAction } from "@/app/summary-actions";

export function FinalizeDate({ date, label }: { date: string; label: string }) {
  const [pending, start] = useTransition();
  const [out, setOut] = useState<string | null>(null);
  return (
    <span>
      <button type="button" className="secondary" disabled={pending}
        onClick={() => start(async () => {
          const r = await finalizeDateAction(date);
          if (!r.ok) setOut(r.error);
          else {
            const ok = r.data.filter((x) => x.ok).length;
            const bad = r.data.filter((x) => !x.ok);
            setOut(`✓ ${ok}${bad.length ? ` · ✕ ${bad.length}: ${bad.map((b) => b.error).join(" | ")}` : ""}`);
          }
        })}>
        {label} ({date})
      </button>
      {out && <div className="msg ok" style={{ marginTop: "0.5rem", whiteSpace: "normal" }}>{out}</div>}
    </span>
  );
}
