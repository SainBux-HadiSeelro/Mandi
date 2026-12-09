/**
 * Input helpers shared by server actions. Form values arrive as strings;
 * empty strings mean "not given". Money stays a string (exact decimal).
 */
import { z } from "zod";

const blankToNull = (v: unknown) =>
  v === undefined || (typeof v === "string" && v.trim() === "") ? null : typeof v === "string" ? v.trim() : v;

export const zText = (max = 500) => z.preprocess(blankToNull, z.string().max(max).nullable().default(null));
export const zRequiredText = (max = 500) =>
  z.preprocess(blankToNull, z.string({ error: "ضروری ہے / Required" }).min(1, "ضروری ہے / Required").max(max));

const MONEY_RE = /^-?\d{1,12}(\.\d{1,2})?$/;
/** Non-negative decimal with up to 2 places, as a string. Blank = "0". */
export const zMoney = () =>
  z.preprocess(
    (v) => {
      const b = blankToNull(typeof v === "number" ? String(v) : v);
      return b === null || b === undefined ? "0" : String(b).replace(/,/g, "");
    },
    z
      .string()
      .regex(MONEY_RE, "درست رقم لکھیں / Enter a valid amount")
      .refine((s) => !s.startsWith("-"), "منفی نہیں ہو سکتا / Cannot be negative"),
  );

export const zId = () =>
  z.preprocess((v) => (blankToNull(v) === null ? null : Number(v)), z.number().int().positive().nullable().default(null));
export const zRequiredId = () =>
  z.preprocess((v) => (blankToNull(v) === null ? undefined : Number(v)), z.number({ error: "ضروری ہے / Required" }).int().positive());

/** Checkbox: "on" / "true" / true → true; missing → false. */
export const zBool = () => z.preprocess((v) => v === true || v === "on" || v === "true" || v === "1", z.boolean());

export const zDate = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ درست نہیں / Invalid date");

export function formToObject(fd: FormData): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("$ACTION")) continue;
    o[k] = typeof v === "string" ? v : v;
  }
  return o;
}

export function fieldErrorsOf(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const k = i.path.join(".") || "_";
    out[k] ??= i.message;
  }
  return out;
}
