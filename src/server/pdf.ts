/**
 * PDF from the print page, rendered by headless Chrome so Urdu Nastaliq is
 * shaped correctly (spec 06). Uses CHROME_PATH, or else finds Chrome or Edge
 * in their usual places (Edge comes with every Windows 10/11 laptop). Without
 * any of them the app falls back to the browser's own Print → Save as PDF.
 */
import { existsSync } from "node:fs";
import puppeteer, { type Browser } from "puppeteer-core";

const g = globalThis as unknown as { __mandiBrowser?: Promise<Browser> };

const pf = process.env["ProgramFiles"] ?? "C:\\Program Files";
const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
const local = process.env["LOCALAPPDATA"] ?? "";
const CANDIDATES = [
  `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
  `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
  ...(local ? [`${local}\\Google\\Chrome\\Application\\chrome.exe`] : []),
  `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

let found: string | null | undefined;
export function chromePath(): string | null {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (found === undefined) found = CANDIDATES.find((c) => existsSync(c)) ?? null;
  return found;
}

export const pdfAvailable = () => !!chromePath();

async function browser(): Promise<Browser> {
  if (!g.__mandiBrowser) {
    g.__mandiBrowser = puppeteer.launch({
      executablePath: chromePath()!,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
    });
    g.__mandiBrowser.catch(() => (g.__mandiBrowser = undefined));
  }
  return g.__mandiBrowser;
}

export async function renderPdf(url: string): Promise<Buffer> {
  const page = await (await browser()).newPage();
  try {
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30_000 });
    await page.evaluateHandle("document.fonts.ready");
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="width:100%;font-size:8px;text-align:center;color:#555"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
    });
    return Buffer.from(pdf);
  } finally {
    await page.close();
  }
}
