"use client";

import { useState, useTransition } from "react";
import { whatsappShareAction } from "@/app/report-actions";
import { Icon } from "./Icon";

/** View / PDF / WhatsApp for one report with its filters (spec 04 §4.11). */
export function ReportButtons({ report, params, labels }: {
  report: string; params: Record<string, string>; labels: { view: string; pdf: string; whatsapp: string };
}) {
  const qs = new URLSearchParams(params).toString();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span style={{ display: "inline-flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
      <a className="btn secondary" href={`/print/${report}?${qs}`} target="_blank" rel="noreferrer"><Icon name="print" size={16} />{labels.view}</a>
      <a className="btn secondary" href={`/api/pdf/${report}?${qs}`} target="_blank" rel="noreferrer"><Icon name="pdf" size={16} />{labels.pdf}</a>
      <button type="button" className="secondary wa-btn" disabled={pending}
        onClick={() => {
          // Open the window first (inside the click) so pop-up blockers allow it.
          const w = window.open("about:blank", "_blank");
          start(async () => {
            const r = await whatsappShareAction(report, params);
            if (r.ok) { if (w) w.location.href = r.data.url; else window.location.href = r.data.url; }
            else { w?.close(); setErr(r.error); }
          });
        }}>
        <Icon name="whatsapp" size={16} />{labels.whatsapp}
      </button>
      {err && <span style={{ color: "var(--danger)" }}>{err}</span>}
    </span>
  );
}
