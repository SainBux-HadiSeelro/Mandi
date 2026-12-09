import type { Metadata, Viewport } from "next";
import { dirOf } from "@/lib/i18n";
import { getLang } from "@/server/lang";
import "./globals.css";

export const metadata: Metadata = { title: "Mandi App / منڈی ایپ" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dirOf(lang)}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@400;700&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
