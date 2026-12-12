import "server-only";
import { cookies } from "next/headers";
import { LANG_COOKIE, translator, type Lang } from "@/lib/i18n";

export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return v === "en" ? "en" : "ur";
}

export async function getT() {
  const lang = await getLang();
  return { lang, t: translator(lang) };
}

export async function getTheme(): Promise<"light" | "dark"> {
  return (await cookies()).get("mandi_theme")?.value === "dark" ? "dark" : "light";
}
