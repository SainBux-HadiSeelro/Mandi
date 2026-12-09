import { NextResponse, type NextRequest } from "next/server";
import { pdfAvailable, renderPdf } from "@/server/pdf";
import { verifyShare } from "@/server/share";

/** GET /api/share/{token} — public bill or statement by a signed link that expires after 7 days (spec 05 §5.3). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const s = await verifyShare(token);
  if (!s) return new NextResponse("یہ لنک ختم ہو چکا ہے / This link has expired", { status: 410, headers: { "content-type": "text/plain; charset=utf-8" } });
  const printUrl = `${req.nextUrl.origin}/print/${s.r}?token=${encodeURIComponent(token)}`;
  if (!pdfAvailable()) return NextResponse.redirect(printUrl);
  const pdf = await renderPdf(printUrl);
  return new NextResponse(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${s.r}.pdf"` } });
}
