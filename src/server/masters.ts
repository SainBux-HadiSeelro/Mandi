/**
 * Masters: regions, areas, localities, products, parties, rates, accounts.
 * Spec 04 §4.6, spec 05 §5.2. Data entry may add, not edit; only Admin edits
 * accounts. A record with entries can be deactivated but never deleted (the
 * foreign keys refuse the delete).
 */
import { z } from "zod";
import { requirePermission, type Permission } from "@/lib/permissions";
import { fieldErrorsOf, zBool, zId, zMoney, zRequiredId, zRequiredText, zText } from "@/lib/validation";
import type { Actor } from "./actor";
import { audit } from "./audit";
import { one, tx, type Db } from "./db-core";
import { AppError } from "./errors";

export const regionSchema = z.object({
  id: zId(),
  name: zRequiredText(100),
  include_in_ar: zBool(),
  work_day: zText(50),
});

export const areaSchema = z.object({
  id: zId(),
  code: zText(5),
  name: zRequiredText(100),
  region_id: zId(),
});

export const localitySchema = z.object({ id: zId(), name: zRequiredText(100) });

export const productSchema = z.object({
  id: zId(),
  name_ur: zRequiredText(40),
  name_en: zText(100),
  code: zText(15),
  category_id: zId(),
  packing_id: zId(),
  direction: z.enum(["outgoing", "incoming"]).default("outgoing"),
  muqadmi: zMoney(),
});

export const partySchema = z
  .object({
    id: zId(),
    code: zText(10),
    name: zRequiredText(150),
    contact_name: zText(100),
    address: zText(300),
    city: zText(100),
    area_id: zId(),
    locality_id: zId(),
    phone: zText(24),
    phone2: zText(24),
    mobile: zText(24),
    whatsapp: zText(24),
    is_customer: zBool(),
    is_supplier: zBool(),
    include_in_ar: zBool(),
    default_local_freight: zMoney(),
    default_mazdoori: zMoney(),
    default_return_rate: zMoney(),
    business_type: zText(100),
  })
  .refine((p) => p.is_customer || p.is_supplier, {
    message: "گاہک یا سپلائر میں سے ایک چنیں / Pick customer or supplier",
    path: ["is_customer"],
  });

export const accountSchema = z.object({
  id: zId(),
  code: zRequiredText(12),
  name: zRequiredText(150),
  type: z.coerce.number().int().min(1).max(8),
  report_group: zText(100),
  parent_id: zId(),
  is_control: zBool(),
  is_cash: zBool(),
});

export const MASTER_TABLES = {
  regions: { schema: regionSchema, add: "masters.add", edit: "masters.edit" },
  areas: { schema: areaSchema, add: "masters.add", edit: "masters.edit" },
  localities: { schema: localitySchema, add: "masters.add", edit: "masters.edit" },
  products: { schema: productSchema, add: "masters.add", edit: "masters.edit" },
  parties: { schema: partySchema, add: "masters.add", edit: "masters.edit" },
  accounts: { schema: accountSchema, add: "accounts.edit", edit: "accounts.edit" },
} as const satisfies Record<string, { schema: z.ZodType; add: Permission; edit: Permission }>;

export type MasterTable = keyof typeof MASTER_TABLES;

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("فارم میں غلطیاں ہیں / Please fix the form", fieldErrorsOf(r.error));
  return r.data;
}

async function upsert(db: Db, actor: Actor, table: MasterTable, row: Record<string, unknown>): Promise<number> {
  const { id, ...data } = row as { id: number | null } & Record<string, unknown>;
  const cols = Object.keys(data);
  if (id) {
    const before = await one(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id], db);
    if (!before) throw new AppError("ریکارڈ نہیں ملا / Record not found");
    const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(", ");
    const after = await one(`UPDATE ${table} SET ${sets} WHERE id = $1 RETURNING *`, [id, ...cols.map((c) => data[c])], db);
    await audit(db, actor.id, "update", table, id, before, after);
    return id;
  }
  const ph = cols.map((_, i) => `$${i + 2}`).join(", ");
  const after = await one<{ id: number }>(
    `INSERT INTO ${table} (created_by, ${cols.join(", ")}) VALUES ($1, ${ph}) RETURNING *`,
    [actor.id, ...cols.map((c) => data[c])],
    db,
  );
  await audit(db, actor.id, "create", table, after!.id, null, after);
  return after!.id;
}

/** Add or edit one master row. Returns its id. */
export async function saveMaster(actor: Actor, table: MasterTable, input: unknown): Promise<number> {
  const cfg = MASTER_TABLES[table];
  requirePermission(actor.role, cfg.add);
  const row = parse(cfg.schema, input) as Record<string, unknown> & { id: number | null };
  requirePermission(actor.role, row.id ? cfg.edit : cfg.add);
  return tx(async (c) => {
    if (table === "accounts") await checkAccount(c, row as z.infer<typeof accountSchema>);
    return upsert(c, actor, table, row);
  });
}

/**
 * Chart of accounts rules: a parent may not be the account itself or one of
 * its own children, and the control/cash flags cannot change once the
 * account has ledger entries (old rows would break the AR/AP party rule).
 */
async function checkAccount(c: Db, a: z.infer<typeof accountSchema>) {
  if (a.parent_id && a.id) {
    if (a.parent_id === a.id) throw new AppError("کھاتہ اپنا ہی پیرنٹ نہیں ہو سکتا / An account cannot be its own parent", { parent_id: "Parent" });
    const loop = await one<{ hit: boolean }>(
      `WITH RECURSIVE up(id, parent_id, depth) AS (
         SELECT id, parent_id, 1 FROM accounts WHERE id = $1
         UNION ALL SELECT x.id, x.parent_id, up.depth + 1 FROM accounts x JOIN up ON x.id = up.parent_id WHERE up.depth < 50
       ) SELECT bool_or(id = $2) AS hit FROM up`, [a.parent_id, a.id], c);
    if (loop?.hit) throw new AppError("یہ پیرنٹ اسی کھاتے کے نیچے ہے، چکر بن جائے گا / That parent is under this account (it would make a loop)", { parent_id: "Parent" });
  }
  if (a.id) {
    const cur = await one<{ is_control: boolean; is_cash: boolean; used: boolean }>(
      "SELECT is_control, is_cash, EXISTS (SELECT 1 FROM ledger_entries WHERE account_id = $1) AS used FROM accounts WHERE id = $1", [a.id], c);
    if (cur?.used && (cur.is_control !== a.is_control || cur.is_cash !== a.is_cash)) {
      throw new AppError("اس کھاتے میں اندراج ہیں؛ کنٹرول یا نقد کی نشانی نہیں بدل سکتی / This account has entries; its control and cash flags cannot change",
        { [cur.is_control !== a.is_control ? "is_control" : "is_cash"]: "Locked" });
    }
  }
}

/** Deactivate or reactivate. Always allowed for editors, even with entries. */
export async function setActive(actor: Actor, table: MasterTable, id: number, active: boolean): Promise<void> {
  const cfg = MASTER_TABLES[table];
  requirePermission(actor.role, cfg.edit);
  await tx(async (c) => {
    const before = await one(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id], c);
    if (!before) throw new AppError("ریکارڈ نہیں ملا / Record not found");
    await c.query(`UPDATE ${table} SET active = $2 WHERE id = $1`, [id, active]);
    await audit(c, actor.id, active ? "activate" : "deactivate", table, id, before, { ...before, active });
  });
}

/**
 * Delete a master row that has never been used. A row with entries (summaries,
 * ledger lines, rates...) is refused by its foreign keys; the caller shows
 * "deactivate instead".
 */
export async function deleteMaster(actor: Actor, table: MasterTable, id: number): Promise<void> {
  const cfg = MASTER_TABLES[table];
  requirePermission(actor.role, cfg.edit);
  await tx(async (c) => {
    const before = await one(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id], c);
    if (!before) throw new AppError("ریکارڈ نہیں ملا / Record not found");
    await c.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    await audit(c, actor.id, "delete", table, id, before, null);
  });
}

/* ---------------- rates ---------------- */

export const productPriceSchema = z.object({
  area_id: zRequiredId(),
  product_id: zRequiredId(),
  rate: zMoney(),
  incentive: zMoney(),
});

export const supplierRateSchema = z.object({
  supplier_id: zRequiredId(),
  product_id: zRequiredId(),
  local_freight: zMoney(),
  mazdoori: zMoney(),
});

/** Save many area × product rates at once (the rates grid). Data entry may add new cells, not change existing ones. */
export async function saveProductPrices(actor: Actor, rows: unknown[]): Promise<number> {
  requirePermission(actor.role, "masters.add");
  const parsed = rows.map((r) => parse(productPriceSchema, r));
  return tx(async (c) => {
    let n = 0;
    for (const r of parsed) {
      const before = await one<{ id: number; rate: string; incentive: string }>(
        "SELECT * FROM product_prices WHERE area_id = $1 AND product_id = $2 FOR UPDATE",
        [r.area_id, r.product_id],
        c,
      );
      if (before) {
        if (before.rate === r.rate && before.incentive === r.incentive) continue;
        requirePermission(actor.role, "masters.edit");
        const after = await one("UPDATE product_prices SET rate = $2, incentive = $3 WHERE id = $1 RETURNING *", [before.id, r.rate, r.incentive], c);
        await audit(c, actor.id, "update", "product_prices", before.id, before, after);
      } else {
        const after = await one<{ id: number }>(
          "INSERT INTO product_prices (area_id, product_id, rate, incentive, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *",
          [r.area_id, r.product_id, r.rate, r.incentive, actor.id],
          c,
        );
        await audit(c, actor.id, "create", "product_prices", after!.id, null, after);
      }
      n++;
    }
    return n;
  });
}

export async function saveSupplierRates(actor: Actor, rows: unknown[]): Promise<number> {
  requirePermission(actor.role, "masters.add");
  const parsed = rows.map((r) => parse(supplierRateSchema, r));
  return tx(async (c) => {
    let n = 0;
    for (const r of parsed) {
      const before = await one<{ id: number; local_freight: string; mazdoori: string }>(
        "SELECT * FROM supplier_product_rates WHERE supplier_id = $1 AND product_id = $2 FOR UPDATE",
        [r.supplier_id, r.product_id],
        c,
      );
      if (before) {
        if (before.local_freight === r.local_freight && before.mazdoori === r.mazdoori) continue;
        requirePermission(actor.role, "masters.edit");
        const after = await one(
          "UPDATE supplier_product_rates SET local_freight = $2, mazdoori = $3 WHERE id = $1 RETURNING *",
          [before.id, r.local_freight, r.mazdoori],
          c,
        );
        await audit(c, actor.id, "update", "supplier_product_rates", before.id, before, after);
      } else {
        const after = await one<{ id: number }>(
          "INSERT INTO supplier_product_rates (supplier_id, product_id, local_freight, mazdoori, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *",
          [r.supplier_id, r.product_id, r.local_freight, r.mazdoori, actor.id],
          c,
        );
        await audit(c, actor.id, "create", "supplier_product_rates", after!.id, null, after);
      }
      n++;
    }
    return n;
  });
}

/**
 * Line defaults when a product is picked on a summary line (spec 2.1):
 * fare and incentive from product_prices (product, destination area); wapsi
 * from the supplier; local freight and mazdoori from supplier_product_rates,
 * falling back to the supplier's defaults.
 */
export async function getLineDefaults(actor: Actor, areaId: number, productId: number, supplierId?: number | null) {
  requirePermission(actor.role, "summary.draft");
  const price = await one<{ rate: string; incentive: string }>(
    "SELECT rate, incentive FROM product_prices WHERE area_id = $1 AND product_id = $2",
    [areaId, productId],
  );
  let return_rate = "0.00", local_freight = "0.00", mazdoori = "0.00";
  if (supplierId) {
    const sup = await one<{ default_return_rate: string; default_local_freight: string; default_mazdoori: string }>(
      "SELECT default_return_rate, default_local_freight, default_mazdoori FROM parties WHERE id = $1",
      [supplierId],
    );
    const spr = await one<{ local_freight: string; mazdoori: string }>(
      "SELECT local_freight, mazdoori FROM supplier_product_rates WHERE supplier_id = $1 AND product_id = $2",
      [supplierId, productId],
    );
    return_rate = sup?.default_return_rate ?? "0.00";
    local_freight = spr?.local_freight ?? sup?.default_local_freight ?? "0.00";
    mazdoori = spr?.mazdoori ?? sup?.default_mazdoori ?? "0.00";
  }
  return {
    unit_price: price?.rate ?? "0.00",
    incentive: price?.incentive ?? "0.00",
    return_rate,
    local_freight,
    mazdoori,
  };
}
