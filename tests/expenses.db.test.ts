import { beforeAll, expect, it } from "vitest";
import type { Actor } from "@/server/actor";
import { pool } from "@/server/db-core";
import { expenseHeads, expenses } from "@/server/expenses";
import { createMoneyVoucher, reverseVoucher } from "@/server/vouchers";
import { accountId, describeDb, makeUser } from "./support/db";

describeDb("Expenses screen", () => {
  let acct: Actor, admin: Actor;
  beforeAll(async () => { acct = await makeUser("accountant"); admin = await makeUser("admin"); });

  it("lists expense postings in the range with totals by head, and a reversal nets to zero", async () => {
    const rent = await accountId("6100"), salaries = await accountId("6110");
    const heads = await expenseHeads(pool());
    expect(heads.map((h) => h.value)).toEqual(expect.arrayContaining([rent]));
    expect(heads.some((h) => h.label.startsWith("1004") || h.label.startsWith("6450"))).toBe(false);

    await createMoneyVoucher(acct, { kind: "EXP", date: "2034-03-05", amount: "1200", expense_account_id: String(rent), narration: "rent" });
    const v = await createMoneyVoucher(acct, { kind: "EXP", date: "2034-03-06", amount: "300", expense_account_id: String(salaries) });
    await createMoneyVoucher(acct, { kind: "EXP", date: "2034-04-01", amount: "999", expense_account_id: String(rent) });

    const march = await expenses(pool(), { from: "2034-03-01", to: "2034-03-31", account: null });
    expect(march.rows).toHaveLength(2);
    expect(march.total).toBe("1500.00");
    expect(march.heads[0]!.account_id).toBe(rent);

    const onlyRent = await expenses(pool(), { from: "2034-03-01", to: "2034-03-31", account: rent });
    expect(onlyRent.total).toBe("1200.00");

    await reverseVoucher(admin, v.id, "wrong amount");
    // Old unsorted 6450 postings stay out of the expense totals until reviewed.
    await createMoneyVoucher(acct, { kind: "EXP", date: "2034-03-07", amount: "50", expense_account_id: String(await accountId("6450")) }).catch(() => undefined);
    expect((await expenses(pool(), { from: "2034-03-01", to: "2034-03-31", account: null })).total).toBe("1200.00");

    const after = await expenses(pool(), { from: "2034-01-01", to: "2034-12-31", account: salaries });
    expect(after.total).toBe("0.00");
  });
});
