import type { Metadata, Viewport } from "next";
import { dirOf } from "@/lib/i18n";
import { getLang, getTheme } from "@/server/lang";
import "@fontsource/noto-nastaliq-urdu/400.css";
import "@fontsource/noto-nastaliq-urdu/700.css";
import "./globals.css";

export const metadata: Metadata = { title: "Mandi App / منڈی ایپ" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const theme = await getTheme();
  return (
    <html lang={lang} dir={dirOf(lang)} data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
