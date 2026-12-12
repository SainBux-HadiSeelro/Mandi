"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { LANG_COOKIE } from "@/lib/i18n";
import { formToObject } from "@/lib/validation";
import { SESSION_COOKIE, currentUser } from "@/server/auth";
import { login, logout } from "@/server/auth-core";
import { run, type Result } from "@/server/errors";
import {
  MASTER_TABLES,
  deleteMaster,
  saveMaster,
  saveProductPrices,
  saveSupplierRates,
  setActive,
  type MasterTable,
} from "@/server/masters";
import { saveUser } from "@/server/users";

async function actor() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export type FormState = Result<number> | null;

export async function loginAction(_prev: { error?: string } | null, fd: FormData) {
  const res = await login(String(fd.get("username") ?? ""), String(fd.get("password") ?? ""));
  if (!res.ok) return { error: res.error };
  (await cookies()).set(SESSION_COOKIE, res.token, {
    httpOnly: true,
    sameSite: "lax",
    // Secure when served over https (directly or behind a proxy); plain http on a shop LAN still works.
    secure: process.env.COOKIE_SECURE === "true" || (await headers()).get("x-forwarded-proto") === "https",
    path: "/",
    expires: res.expiresAt,
  });
  redirect("/dashboard");
}

export async function logoutAction() {
  const jar = await cookies();
  await logout(jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

/** Switches the language and stays on the same screen. */
export async function setLangAction(lang: string) {
  (await cookies()).set(LANG_COOKIE, lang === "en" ? "en" : "ur", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  refresh();
}

function assertTable(t: string): asserts t is MasterTable {
  if (!(t in MASTER_TABLES)) throw new Error("unknown table");
}

export async function saveMasterAction(table: string, _prev: FormState, fd: FormData): Promise<FormState> {
  assertTable(table);
  const u = await actor();
  const r = await run(() => saveMaster(u, table, formToObject(fd)));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function setActiveAction(table: string, id: number, active: boolean): Promise<Result<void>> {
  assertTable(table);
  const u = await actor();
  const r = await run(() => setActive(u, table, id, active));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function deleteMasterAction(table: string, id: number): Promise<Result<void>> {
  assertTable(table);
  const u = await actor();
  const r = await run(() => deleteMaster(u, table, id));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function saveProductPricesAction(rows: unknown[]): Promise<Result<number>> {
  const u = await actor();
  const r = await run(() => saveProductPrices(u, rows));
  if (r.ok) revalidatePath("/products/rates");
  return r;
}

export async function saveSupplierRatesAction(rows: unknown[]): Promise<Result<number>> {
  const u = await actor();
  const r = await run(() => saveSupplierRates(u, rows));
  if (r.ok) revalidatePath("/products/rates");
  return r;
}

export async function saveUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const u = await actor();
  const r = await run(() => saveUser(u, { ...formToObject(fd), perms: fd.getAll("perms").map(String) }));
  if (r.ok) revalidatePath("/settings/users");
  return r;
}
