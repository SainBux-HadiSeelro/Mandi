/**
 * PDF from the print page, rendered by headless Chrome so Urdu Nastaliq is
 * shaped correctly (spec 06). Set CHROME_PATH to a Chrome/Chromium binary;
 * without it the app falls back to the browser's own Print → Save as PDF.
 */
import puppeteer, { type Browser } from "puppeteer-core";

const g = globalThis as unknown as { __mandiBrowser?: Promise<Browser> };

export const pdfAvailable = () => !!process.env.CHROME_PATH;

async function browser(): Promise<Browser> {
  if (!g.__mandiBrowser) {
    g.__mandiBrowser = puppeteer.launch({
      executablePath: process.env.CHROME_PATH,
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
