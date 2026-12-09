"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/server/auth";
import { cancelBardanaMove, saveBardanaMove } from "@/server/bardana";
import { deleteChallanDraft, finalizeChallan, reverseChallan, saveChallanDraft } from "@/server/challans";
import { run, type Result } from "@/server/errors";

async function actor() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function saveChallanAction(input: unknown): Promise<Result<{ id: number; challan_no: string }>> {
  const u = await actor();
  const r = await run(() => saveChallanDraft(u, input));
  if (r.ok) revalidatePath("/challans");
  return r;
}

/** Save then finalize, so what is posted is exactly what is on screen. */
export async function saveAndFinalizeChallanAction(input: unknown): Promise<Result<{ id: number; voucher_no: string | null }>> {
  const u = await actor();
  const saved = await run(() => saveChallanDraft(u, input));
  if (!saved.ok) return saved;
  const r = await run(() => finalizeChallan(u, saved.data.id));
  revalidatePath("/challans");
  return r.ok ? { ok: true, data: { id: saved.data.id, voucher_no: r.data.voucher_no } } : r;
}

export async function reverseChallanAction(id: number, reason: string) {
  const u = await actor();
  const r = await run(() => reverseChallan(u, id, reason));
  if (r.ok) revalidatePath("/challans");
  return r;
}

export async function deleteChallanAction(id: number) {
  const u = await actor();
  const r = await run(() => deleteChallanDraft(u, id));
  if (r.ok) revalidatePath("/challans");
  return r;
}

export async function saveBardanaAction(input: unknown) {
  const u = await actor();
  const r = await run(() => saveBardanaMove(u, input));
  if (r.ok) revalidatePath("/bardana");
  return r;
}

export async function cancelBardanaAction(id: number, reason: string) {
  const u = await actor();
  const r = await run(() => cancelBardanaMove(u, id, reason));
  if (r.ok) revalidatePath("/bardana");
  return r;
}
