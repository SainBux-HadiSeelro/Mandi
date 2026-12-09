"use client";

import { useTransition } from "react";
import { setLangAction } from "@/app/actions";
import { Icon } from "./Icon";

export function LangSwitch({ lang, label }: { lang: "ur" | "en"; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="link" disabled={pending} onClick={() => start(() => setLangAction(lang === "ur" ? "en" : "ur"))}>
      <Icon name="language" size={16} />{label}
    </button>
  );
}
