"use client";

import { useState } from "react";
import { Icon } from "./Icon";

export const THEME_COOKIE = "mandi_theme";

/** Light / dark switch. Remembered in a cookie so the server renders the same theme next time. */
export function ThemeToggle({ initial, labels }: { initial: "light" | "dark"; labels: { dark: string; light: string } }) {
  const [theme, setTheme] = useState(initial);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="pill-btn" aria-pressed={theme === "dark"}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        setTheme(next);
      }}>
      <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />{theme === "dark" ? labels.light : labels.dark}
    </button>
  );
}
