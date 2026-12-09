"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/server/auth";
import { run, type Result } from "@/server/errors";
import { getLineDefaults } from "@/server/masters";
import {
  deleteSummaryDraft,
  finalizeSummariesForDate,
  finalizeSummary,
  reverseSummary,
  saveSummaryDraft,
} from "@/server/summaries";

async function actor() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function saveSummaryAction(input: unknown): Promise<Result<{ id: number; summary_no: string }>> {
  const u = await actor();
  const r = await run(() => saveSummaryDraft(u, input));
  if (r.ok) revalidatePath("/summaries");
  return r;
}

/** Save then finalize, so what is posted is exactly what is on screen. */
export async function saveAndFinalizeAction(input: unknown): Promise<Result<{ id: number; voucher_no: string }>> {
  const u = await actor();
  const saved = await run(() => saveSummaryDraft(u, input));
  if (!saved.ok) return saved;
  const r = await run(() => finalizeSummary(u, saved.data.id));
  revalidatePath("/summaries");
  revalidatePath("/dashboard");
  return r.ok ? { ok: true, data: { id: saved.data.id, voucher_no: r.data.voucher_no } } : r;
}

export async function reverseSummaryAction(id: number, reason: string) {
  const u = await actor();
  const r = await run(() => reverseSummary(u, id, reason));
  revalidatePath("/summaries");
  revalidatePath(`/summaries/${id}`);
  return r;
}

export async function deleteSummaryAction(id: number) {
  const u = await actor();
  const r = await run(() => deleteSummaryDraft(u, id));
  if (r.ok) revalidatePath("/summaries");
  return r;
}

export async function finalizeDateAction(date: string) {
  const u = await actor();
  const r = await run(() => finalizeSummariesForDate(u, date));
  revalidatePath("/summaries");
  revalidatePath("/dashboard");
  return r;
}

export async function lineDefaultsAction(areaId: number, productId: number, supplierId: number | null) {
  const u = await actor();
  return run(() => getLineDefaults(u, areaId, productId, supplierId));
}
