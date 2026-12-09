/**
 * Amount in Urdu words for bills (replaces the old VBA Urdu(n)).
 * Uses the South Asian system: سو، ہزار، لاکھ، کروڑ، ارب.
 * Check the wording against a few old printed bills before go-live.
 */
import { Num, r2 } from "./money";

// 0–99. Urdu numbers below 100 are irregular, so they are listed in full.
const UNDER_100 = [
  "صفر", "ایک", "دو", "تین", "چار", "پانچ", "چھ", "سات", "آٹھ", "نو",
  "دس", "گیارہ", "بارہ", "تیرہ", "چودہ", "پندرہ", "سولہ", "سترہ", "اٹھارہ", "انیس",
  "بیس", "اکیس", "بائیس", "تئیس", "چوبیس", "پچیس", "چھبیس", "ستائیس", "اٹھائیس", "انتیس",
  "تیس", "اکتیس", "بتیس", "تینتیس", "چونتیس", "پینتیس", "چھتیس", "سینتیس", "اڑتیس", "انتالیس",
  "چالیس", "اکتالیس", "بیالیس", "تینتالیس", "چوالیس", "پینتالیس", "چھیالیس", "سینتالیس", "اڑتالیس", "انچاس",
  "پچاس", "اکاون", "باون", "ترپن", "چون", "پچپن", "چھپن", "ستاون", "اٹھاون", "انسٹھ",
  "ساٹھ", "اکسٹھ", "باسٹھ", "تریسٹھ", "چونسٹھ", "پینسٹھ", "چھیاسٹھ", "سڑسٹھ", "اڑسٹھ", "انہتر",
  "ستر", "اکہتر", "بہتر", "تہتر", "چوہتر", "پچھتر", "چھہتر", "ستتر", "اٹھہتر", "اناسی",
  "اسی", "اکیاسی", "بیاسی", "تراسی", "چوراسی", "پچاسی", "چھیاسی", "ستاسی", "اٹھاسی", "نواسی",
  "نوے", "اکانوے", "بانوے", "ترانوے", "چورانوے", "پچانوے", "چھیانوے", "ستانوے", "اٹھانوے", "ننانوے",
] as const;

if (UNDER_100.length !== 100) throw new Error("UNDER_100 must have 100 entries");

const SCALES: [bigint, string][] = [
  [1_000_000_000n, "ارب"],
  [10_000_000n, "کروڑ"],
  [100_000n, "لاکھ"],
  [1_000n, "ہزار"],
  [100n, "سو"],
];

function wholeToWords(n: bigint): string {
  if (n === 0n) return UNDER_100[0];
  const parts: string[] = [];
  let rest = n;
  for (const [size, word] of SCALES) {
    if (rest >= size) {
      const count = rest / size;
      // Above 99 ارب, say the count in words recursively.
      parts.push(`${count < 100n ? UNDER_100[Number(count)] : wholeToWords(count)} ${word}`);
      rest %= size;
    }
  }
  if (rest > 0n) parts.push(UNDER_100[Number(rest)]!);
  return parts.join(" ");
}

/** Number in words, no currency: 125000 → "ایک لاکھ پچیس ہزار". */
export function urduNumberInWords(n: Num): string {
  const v = r2(n);
  const neg = v.isNegative();
  const whole = BigInt(v.abs().trunc().toFixed(0));
  const words = wholeToWords(whole);
  return neg ? `منفی ${words}` : words;
}

/** Amount for bills: "ایک لاکھ پچیس ہزار روپے" (+ "اور پچاس پیسے" when there are paisa), ending with "صرف". */
export function urduAmountInWords(n: Num): string {
  const v = r2(n);
  const neg = v.isNegative();
  const abs = v.abs();
  const rupees = BigInt(abs.trunc().toFixed(0));
  const paisa = Number(abs.minus(abs.trunc()).times(100).toFixed(0));
  let s = `${wholeToWords(rupees)} روپے`;
  if (paisa > 0) s += ` اور ${UNDER_100[paisa]} پیسے`;
  s += " صرف";
  return neg ? `منفی ${s}` : s;
}
