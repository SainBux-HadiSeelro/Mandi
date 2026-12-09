import { NextResponse } from "next/server";
import { businessToday } from "@/lib/rules";
import { currentUser } from "@/server/auth";
import { backupZip } from "@/server/accounts-reports";

/** GET /api/export/backup — zip of one CSV per table (Admin). Spec 05 §5.3. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new NextResponse("Login required", { status: 401 });
  if (user.role !== "admin") return new NextResponse("Not allowed", { status: 403 });
  const zip = await backupZip(user);
  return new NextResponse(new Uint8Array(zip), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="mandi-backup-${businessToday()}.zip"` },
  });
}
