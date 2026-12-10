import { NextResponse, type NextRequest } from "next/server";
import { can, type Permission } from "@/lib/permissions";
import { businessToday } from "@/lib/rules";
import { currentUser } from "@/server/auth";
import { pdfAvailable, renderPdf } from "@/server/pdf";
import { REPORTS, type ReportName } from "@/server/reports";
import { signShare } from "@/server/share";

/** GET /api/pdf/{report}?params — PDF for any bill or statement (spec 05 §5.3). Login required. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  if (!(report in REPORTS)) return new NextResponse("Not found", { status: 404 });
  const name = report as ReportName;
  const user = await currentUser();
  if (!user) return new NextResponse("Login required", { status: 401 });
  if (!can(user.role, REPORTS[name].perm as Permission)) return new NextResponse("Not allowed", { status: 403 });
  const p = Object.fromEntries(REPORTS[name].params.map((k) => [k, req.nextUrl.searchParams.get(k) ?? ""]));
  if (!pdfAvailable()) {
    // No server Chrome: open the print page, where the browser saves it as PDF.
    return NextResponse.redirect(new URL(`/print/${name}?${new URLSearchParams(p)}`, req.nextUrl.origin));
  }
  const token = await signShare(name, p, 60_000);
  const pdf = await renderPdf(`${req.nextUrl.origin}/print/${name}?token=${encodeURIComponent(token)}`);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}-${Object.values(p).filter(Boolean).join("-") || businessToday()}.pdf"` },
  });
}
