/**
 * Receipts, payments and expenses (spec 2.6, spec 05 §5.2). Accountant+.
 * Cash book entries always use a cash/bank account as the other side.
 */
import { z } from "zod";
import { buildExpense, buildPayment, buildReceipt, buildReversal } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zDate, zId, zMoney, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, tx, type Db } from "./db-core";
import { AppError } from "./errors";
import { accountIdByCode, loadVoucher, postVoucher } from "./ledger";

export const moneyVoucherSchema = z.object({
  kind: z.enum(["REC", "PAY", "EXP"]),
  date: zDate(),
  amount: zMoney().refine((v) => Number(v) > 0, "رقم 0 سے زیادہ ہو / Amount must be more than 0"),
  cash_account_id: zId(),
  party_id: zId(),
  expense_account_id: zId(),
  narration: zText(300),
});

async function cashAccount(db: Db, id: number | null): Promise<number> {
  if (!id) return accountIdByCode(db, "1004");
  const a = await one<{ is_cash: boolean }>("SELECT is_cash FROM accounts WHERE id = $1", [id], db);
  if (!a?.is_cash) throw new AppError("نقد یا بینک کھاتہ چنیں / Pick a cash or bank account", { cash_account_id: "Cash/bank" });
  return id;
}

/**
 * REC: Dr cash/bank, Cr the party (AR for a customer, else AP).
 * PAY: Dr the party (AP for a supplier, else AR), Cr cash/bank.
 * EXP: Dr an expense account (never a cash or control account), Cr cash/bank.
 */
export async function createMoneyVoucher(actor: Actor, input: unknown): Promise<{ id: number; voucher_no: string }> {
  requirePermission(actor.role, "vouchers.write");
  const r = moneyVoucherSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const i = r.data;
  return tx(async (c) => {
    const cash = await cashAccount(c, i.cash_account_id);
    let draft;
    if (i.kind === "EXP") {
      if (!i.expense_account_id) throw new AppError("خرچ کا کھاتہ چنیں / Pick the expense account", { expense_account_id: "Required" });
      const a = await one<{ type: number; is_cash: boolean; is_control: boolean }>("SELECT type, is_cash, is_control FROM accounts WHERE id = $1", [i.expense_account_id], c);
      if (!a || a.is_cash || a.is_control || ![5, 6, 8].includes(a.type)) {
        throw new AppError("یہ خرچ کا کھاتہ نہیں / Not an expense account", { expense_account_id: "Expense account" });
      }
      draft = buildExpense({ date: i.date, amount: i.amount, cashOrBank: cash, expenseAccount: i.expense_account_id, narration: i.narration ?? undefined });
    } else {
      if (!i.party_id) throw new AppError("پارٹی چنیں / Pick the party", { party_id: "Required" });
      const p = await one<{ is_customer: boolean; is_supplier: boolean }>("SELECT is_customer, is_supplier FROM parties WHERE id = $1", [i.party_id], c);
      if (!p) throw new AppError("پارٹی نہیں ملی / Party not found");
      const ar = await accountIdByCode(c, "1040");
      const ap = await accountIdByCode(c, "2000");
      draft =
        i.kind === "REC"
          ? buildReceipt({ date: i.date, amount: i.amount, cashOrBank: cash, ar: p.is_customer ? ar : ap, customer_id: i.party_id, narration: i.narration ?? undefined })
          : buildPayment({ date: i.date, amount: i.amount, cashOrBank: cash, ap: p.is_supplier ? ap : ar, party_id: i.party_id, narration: i.narration ?? undefined });
    }
    const v = await postVoucher(c, draft, { userId: actor.id });
    await audit(c, actor.id, "create", "vouchers", v.id, null, { ...i, voucher_no: v.voucher_no });
    return v;
  });
}

/** Admin: mirror any voucher that is not a summary's (those go through reverseSummary). */
export async function reverseVoucher(actor: Actor, id: number, reason: string) {
  requirePermission(actor.role, "reverse");
  if (!reason?.trim()) throw new AppError("وجہ لکھیں / Give a reason", { reason: "Required" });
  return tx(async (c) => {
    const h = await one<{ type: string; source_summary_id: number | null; reverses_id: number | null }>(
      "SELECT type, source_summary_id, reverses_id FROM vouchers WHERE id = $1 FOR UPDATE", [id], c);
    if (!h) throw new AppError("واؤچر نہیں ملا / Voucher not found");
    if (h.source_summary_id) throw new AppError("سمری کا واؤچر سمری سے ریورس کریں / Reverse a summary voucher from its summary");
    if (h.reverses_id) throw new AppError("یہ خود ایک ریورس واؤچر ہے / This is already a reversal");
    if (await one("SELECT 1 FROM vouchers WHERE reverses_id = $1", [id], c)) throw new AppError("پہلے ہی ریورس ہو چکا / Already reversed");
    const orig = await loadVoucher(c, id);
    const rev = buildReversal(orig, orig.date);
    rev.narration = `Reversal of ${orig.voucher_no}: ${reason.trim()}`;
    const v = await postVoucher(c, rev, { voucherNo: `${orig.voucher_no}-R`, reversesId: id, userId: actor.id });
    await audit(c, actor.id, "reverse", "vouchers", id, null, { reversal: v.voucher_no, reason });
    return v;
  });
}

