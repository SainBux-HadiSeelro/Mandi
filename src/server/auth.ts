import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can, type Permission } from "@/lib/permissions";
import type { Actor } from "./actor";
import { userForToken } from "./auth-core";

export const SESSION_COOKIE = "mandi_session";

export async function currentUser(): Promise<Actor | null> {
  const jar = await cookies();
  return userForToken(jar.get(SESSION_COOKIE)?.value);
}

/** For pages: redirect to /login when signed out, and to a friendly notice when the owner has not allowed this page. */
export async function requireUser(p?: Permission): Promise<Actor> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (p && !can(u, p)) redirect("/no-access");
  return u;
}
