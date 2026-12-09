import { ForbiddenError } from "@/lib/permissions";

/** A user-facing error with optional per-field messages. */
export class AppError extends Error {
  constructor(message: string, public fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "AppError";
  }
}

export type Result<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Turns thrown errors (ours and PostgreSQL's) into the { ok: false } shape of spec 05 §5.1. */
export function toResult(e: unknown): Result<never> {
  if (e instanceof AppError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors };
  if (e instanceof ForbiddenError) return { ok: false, error: "اس کام کی اجازت نہیں / Not allowed" };
  const pgErr = e as { code?: string; message?: string; constraint?: string; detail?: string };
  if (pgErr?.code === "23503") {
    return {
      ok: false,
      error: "یہ ریکارڈ استعمال میں ہے، اسے حذف نہیں کیا جا سکتا۔ غیر فعال کریں / This record has entries; deactivate it instead",
    };
  }
  if (pgErr?.code === "23505") {
    return { ok: false, error: `یہ پہلے سے موجود ہے / Already exists (${pgErr.constraint ?? pgErr.detail ?? ""})` };
  }
  if (pgErr?.code === "23514" || pgErr?.code === "P0001") {
    return { ok: false, error: pgErr.message ?? "Rejected by the database" };
  }
  console.error(e);
  return { ok: false, error: (e as Error)?.message ?? "Unexpected error" };
}

export async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return toResult(e);
  }
}
