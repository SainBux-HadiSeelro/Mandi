/**
 * Bardana: crates, sacks and cartons given to or taken back from a party
 * (spec 03 §3.6). A move is saved as final. When it has a rate it is billed:
 * a BRD voucher, Dr AR (party) / Cr 4050 bardana income for "out", the
 * mirror for "in" (spec 2.6). Admin can cancel a move, which reverses its voucher.
 */
import { z } from "zod";
import { buildReversal, d, money, type VoucherDraft } from "@/lib/rules";
import { requirePermission } from "@/lib/permissions";
import { fieldErrorsOf, zDate, zId, zMoney, zRequiredId, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, q, tx, type Db } from "./db-core";
import { AppError } from "./errors";
import { accountIdByCode, loadVoucher, nextCounter, postVoucher } from "./ledger";

const lineSchema = z.object({
  item_id: zRequiredId(),
  qty: zMoney().refine((v) => Number(v) > 0, "تعداد 0 سے زیادہ ہو / Qty must be more than 0"),
  rate: zMoney(),
});
export const bardanaMoveSchema = z.object({
  date: zDate(),
  party_id: zRequiredId(),
  direction: z.enum(["out", "in"]),
  summary_id: zId(),
  remarks: zText(500),
  lines: z.array(lineSchema).min(1, "کم از کم ایک لائن / At least one line"),
});
export type BardanaMoveInput = z.input<typeof bardanaMoveSchema>;

export function bardanaAmount(lines: { qty: string; rate: string }[]) {
  return money(lines.reduce((s, l) => s.plus(d(l.qty).times(l.rate)), d(0)));
}

export function buildBardanaVoucher(
  m: { move_no: string; date: string; party_id: number; direction: "out" | "in"; amount: string },
  a: { ar: number; income: number },
): VoucherDraft {
  const amt = d(m.amount);
  const out = m.direction === "out";
  return {
    type: "BRD", date: m.date, narration: `Bardana ${m.move_no}`,
    lines: [
      { account_id: a.ar, party_id: m.party_id, debit: out ? amt : d(0), credit: out ? d(0) : amt, memo: "باردانہ / Bardana" },
      { account_id: a.income, debit: out ? d(0) : amt, credit: out ? amt : d(0), memo: "باردانہ / Bardana" },
    ],
  };
}

export async function saveBardanaMove(actor: Actor, input: unknown): Promise<{ id: number; move_no: string; voucher_no: string | null }> {
  requirePermission(actor.role, "summary.draft");
  const r = bardanaMoveSchema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  const i = r.data;
  const amount = bardanaAmount(i.lines);
  // Billing posts to the ledger, so it needs the posting permission.
  if (d(amount).gt(0)) requirePermission(actor.role, "summary.finalize");
  return tx(async (c) => {
    const year = Number(i.date.slice(0, 4));
    const moveNo = `BR-${year}-${String(await nextCounter(c, "BR", year)).padStart(4, "0")}`;
    const m = await one<{ id: number }>(
      `INSERT INTO bardana_moves (move_no, date, party_id, direction, summary_id, remarks, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [moveNo, i.date, i.party_id, i.direction, i.summary_id, i.remarks, actor.id], c);
    for (const l of i.lines) {
      await c.query("INSERT INTO bardana_move_lines (move_id, item_id, qty, rate, created_by) VALUES ($1,$2,$3,$4,$5)", [m!.id, l.item_id, l.qty, l.rate, actor.id]);
    }
    let voucherNo: string | null = null;
    if (d(amount).gt(0)) {
      const draft = buildBardanaVoucher({ move_no: moveNo, date: i.date, party_id: i.party_id, direction: i.direction, amount },
        { ar: await accountIdByCode(c, "1040"), income: await accountIdByCode(c, "4050") });
      const v = await postVoucher(c, draft, { voucherNo: `BRD-${moveNo}`, userId: actor.id });
      await c.query("UPDATE bardana_moves SET voucher_id = $2 WHERE id = $1", [m!.id, v.id]);
      voucherNo = v.voucher_no;
    }
    await audit(c, actor.id, "create", "bardana_moves", m!.id, null, { ...i, move_no: moveNo, amount, voucher_no: voucherNo });
    return { id: m!.id, move_no: moveNo, voucher_no: voucherNo };
  });
}

export async function cancelBardanaMove(actor: Actor, id: number, reason: string) {
  requirePermission(actor.role, "reverse");
  if (!reason?.trim()) throw new AppError("وجہ لکھیں / Give a reason", { reason: "Required" });
  return tx(async (c) => {
    const m = await one<{ status: string; voucher_id: number | null; move_no: string }>("SELECT status, voucher_id, move_no FROM bardana_moves WHERE id = $1 FOR UPDATE", [id], c);
    if (!m) throw new AppError("ریکارڈ نہیں ملا / Not found");
    if (m.status === "cancelled") throw new AppError("پہلے ہی منسوخ / Already cancelled");
    let reversal: string | null = null;
    if (m.voucher_id) {
      const orig = await loadVoucher(c, m.voucher_id);
      const rev = buildReversal(orig, orig.date);
      rev.narration = `Reversal of ${orig.voucher_no}: ${reason.trim()}`;
      reversal = (await postVoucher(c, rev, { voucherNo: `${orig.voucher_no}-R`, reversesId: orig.id, userId: actor.id })).voucher_no;
    }
    await c.query("UPDATE bardana_moves SET status = 'cancelled' WHERE id = $1", [id]);
    await audit(c, actor.id, "reverse", "bardana_moves", id, { status: m.status }, { status: "cancelled", reversal_voucher: reversal, reason });
    return { voucher_no: reversal };
  });
}

/** Crates/sacks still with each party: Σ out − Σ in, per item (cancelled moves left out). */
export async function bardanaBalances(db: Db, asOf: string, partyId: number | null = null) {
  return q<{ party_id: number; party: string; item: string; out_qty: string; in_qty: string; balance: string }>(
    `SELECT p.id AS party_id, p.name AS party, i.name AS item,
            sum(l.qty) FILTER (WHERE m.direction = 'out')::numeric(12,2)::text AS out_qty,
            COALESCE(sum(l.qty) FILTER (WHERE m.direction = 'in'), 0)::numeric(12,2)::text AS in_qty,
            sum(CASE WHEN m.direction = 'out' THEN l.qty ELSE -l.qty END)::numeric(12,2)::text AS balance
     FROM bardana_moves m JOIN bardana_move_lines l ON l.move_id = m.id
     JOIN parties p ON p.id = m.party_id JOIN bardana_items i ON i.id = l.item_id
     WHERE m.status <> 'cancelled' AND m.date <= $1 AND ($2::int IS NULL OR m.party_id = $2)
     GROUP BY p.id, p.name, i.id, i.name
     HAVING sum(CASE WHEN m.direction = 'out' THEN l.qty ELSE -l.qty END) <> 0 OR $2::int IS NOT NULL
     ORDER BY p.name, i.name`, [asOf, partyId], db);
}

export async function bardanaMoves(db: Db, from: string, to: string, partyId: number | null) {
  return q<{ id: number; move_no: string; date: string; party: string; direction: string; items: string; amount: string; status: string; voucher_no: string | null; remarks: string | null }>(
    `SELECT m.id, m.move_no, m.date, p.name AS party, m.direction, m.status, m.remarks, v.voucher_no,
            string_agg(i.name || ' × ' || trim(to_char(l.qty, 'FM999999990.##')), '، ' ORDER BY l.id) AS items,
            sum(l.qty * l.rate)::numeric(14,2)::text AS amount
     FROM bardana_moves m JOIN parties p ON p.id = m.party_id
     JOIN bardana_move_lines l ON l.move_id = m.id JOIN bardana_items i ON i.id = l.item_id
     LEFT JOIN vouchers v ON v.id = m.voucher_id
     WHERE m.date BETWEEN $1 AND $2 AND ($3::int IS NULL OR m.party_id = $3)
     GROUP BY m.id, p.name, v.voucher_no ORDER BY m.date DESC, m.id DESC`, [from, to, partyId], db);
}
