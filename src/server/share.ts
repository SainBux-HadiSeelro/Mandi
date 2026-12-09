/**
 * Signed links to a printable bill or statement, so a WhatsApp receiver can
 * open it without logging in. Spec 05 §5.3–5.4: expires after 7 days.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { one } from "./db-core";

export const SHARE_DAYS = 7;
export type ReportParams = Record<string, string>;
export interface SharePayload { r: string; p: ReportParams; exp: number }

async function secret(): Promise<string> {
  const r = await one<{ share_secret: string | null }>("SELECT share_secret FROM settings WHERE id = 1");
  if (!r?.share_secret) throw new Error("share secret missing; run migrations");
  return r.share_secret;
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");

export async function signShare(report: string, params: ReportParams, ttlMs = SHARE_DAYS * 86_400_000): Promise<string> {
  const body = b64(JSON.stringify({ r: report, p: params, exp: Date.now() + ttlMs } satisfies SharePayload));
  const sig = createHmac("sha256", await secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export async function verifyShare(token: string | undefined | null): Promise<SharePayload | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", await secret()).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as SharePayload;
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
