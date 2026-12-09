"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject } from "@/lib/validation";
import { can, type Permission } from "@/lib/permissions";
import { currentUser } from "@/server/auth";
import { whatsappLink } from "@/server/dashboard";
import { one } from "@/server/db";
import { run, type Result } from "@/server/errors";
import { REPORTS, type ReportName } from "@/server/reports";
import { signShare } from "@/server/share";
import { createMoneyVoucher, reverseVoucher } from "@/server/vouchers";

async function actor() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

async function baseUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

/**
 * Builds a wa.me link to the party with a short Urdu message and a signed
 * 7-day link to the bill or statement (spec 05 §5.4).
 */
export async function whatsappShareAction(report: string, params: Record<string, string>): Promise<Result<{ url: string; link: string; hasPhone: boolean }>> {
  const u = await actor();
  return run(async () => {
    if (!(report in REPORTS)) throw new Error("unknown report");
    const name = report as ReportName;
    if (!can(u.role, REPORTS[name].perm as Permission)) throw new Error("Not allowed");
    const p = Object.fromEntries(REPORTS[name].params.map((k) => [k, params[k] ?? ""]));
    const link = `${await baseUrl()}/api/share/${await signShare(name, p)}`;
    let phone: string | null = null;
    let text = link;
    if (name === "waybill") {
      const s = await one<{ summary_no: string; date: string; sale_total: string; phone: string | null }>(
        `SELECT s.summary_no, s.date, s.sale_total, COALESCE(c.whatsapp, c.mobile) AS phone FROM summaries s JOIN parties c ON c.id = s.customer_id WHERE s.id = $1`,
        [Number(p.id)]);
      phone = s?.phone ?? null;
      if (s) text = `سمری ${s.summary_no} مورخہ ${s.date}، کل کرایہ ${Number(s.sale_total).toLocaleString("en-PK")} روپے۔ بل: ${link}`;
    } else {
      const partyId = Number(name === "statement" ? p.party : p.supplier);
      const party = await one<{ name: string; phone: string | null }>("SELECT name, COALESCE(whatsapp, mobile) AS phone FROM parties WHERE id = $1", [partyId]);
      phone = party?.phone ?? null;
      text = `${party?.name ?? ""}، آپ کا ${name === "statement" ? "کھاتہ" : name === "mandi" ? "منڈی کاپی" : "زمیندار کاپی"}: ${link}`;
    }
    const url = whatsappLink(phone, text) ?? `https://wa.me/?text=${encodeURIComponent(text)}`;
    return { url, link, hasPhone: !!phone };
  });
}

export type VoucherFormState = Result<{ id: number; voucher_no: string }> | null;

export async function moneyVoucherAction(_prev: VoucherFormState, fd: FormData): Promise<VoucherFormState> {
  const u = await actor();
  const r = await run(() => createMoneyVoucher(u, formToObject(fd)));
  if (r.ok) {
    revalidatePath("/ledger", "layout");
    revalidatePath("/dashboard");
  }
  return r;
}

export async function reverseVoucherAction(id: number, reason: string) {
  const u = await actor();
  const r = await run(() => reverseVoucher(u, id, reason));
  if (r.ok) revalidatePath("/ledger", "layout");
  return r;
}

export async function journalAction(input: unknown) {
  const u = await actor();
  const { createJournal } = await import("@/server/accounts-reports");
  const r = await run(() => createJournal(u, input));
  if (r.ok) revalidatePath("/vouchers");
  return r;
}

export async function settingsAction(_prev: Result<void> | null, fd: FormData): Promise<Result<void>> {
  const u = await actor();
  const { updateSettings } = await import("@/server/accounts-reports");
  const r = await run(() => updateSettings(u, formToObject(fd)));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
