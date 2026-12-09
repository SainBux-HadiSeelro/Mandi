"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/server/auth";
import { run } from "@/server/errors";
import { markProfitReviewed, mergeRecords, reassign6450 } from "@/server/review";

async function actor() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function reassign6450Action(input: unknown) {
  const u = await actor();
  const r = await run(() => reassign6450(u, input));
  if (r.ok) revalidatePath("/review", "layout");
  return r;
}

export async function mergeAction(input: unknown) {
  const u = await actor();
  const r = await run(() => mergeRecords(u, input));
  if (r.ok) revalidatePath("/review", "layout");
  return r;
}

export async function markProfitAction(input: unknown) {
  const u = await actor();
  const r = await run(() => markProfitReviewed(u, input));
  if (r.ok) revalidatePath("/review", "layout");
  return r;
}
