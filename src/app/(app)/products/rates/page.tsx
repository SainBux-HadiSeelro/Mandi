import { str } from "@/components/Pager";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import { areaOptions, supplierOptions } from "@/server/lookups";
import { RatesGrid } from "./RatesGrid";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function RatesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const sp = await searchParams;
  const tab = str(sp.tab) === "supplier" ? "supplier" : "area";
  const ownerId = Number(str(sp.id)) || 0;
  const owners = tab === "area" ? await areaOptions() : await supplierOptions();

  let rows: { product_id: number; product: string; a: string; b: string }[] = [];
  if (ownerId) {
    rows =
      tab === "area"
        ? await q(
            `SELECT p.id AS product_id, p.name_ur AS product, COALESCE(pp.rate, 0)::text AS a, COALESCE(pp.incentive, 0)::text AS b
             FROM products p LEFT JOIN product_prices pp ON pp.product_id = p.id AND pp.area_id = $1
             WHERE p.active ORDER BY p.name_ur`, [ownerId])
        : await q(
            `SELECT p.id AS product_id, p.name_ur AS product, COALESCE(r.local_freight, 0)::text AS a, COALESCE(r.mazdoori, 0)::text AS b
             FROM products p LEFT JOIN supplier_product_rates r ON r.product_id = p.id AND r.supplier_id = $1
             WHERE p.active ORDER BY p.name_ur`, [ownerId]);
  }

  return (
    <>
      <h1>{t("rates")}</h1>
      <div className="toolbar">
        <a className={`btn ${tab === "area" ? "" : "secondary"}`} href="?tab=area">{t("area_rates")}</a>
        <a className={`btn ${tab === "supplier" ? "" : "secondary"}`} href="?tab=supplier">{t("supplier_rates")}</a>
      </div>
      <form className="toolbar">
        <input type="hidden" name="tab" value={tab} />
        <div className="field grow">
          <label>{tab === "area" ? t("area") : t("supplier")}</label>
          <select name="id" defaultValue={ownerId || ""}>
            <option value="">—</option>
            {owners.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <button type="submit" className="secondary">{t("search")}</button>
      </form>
      {ownerId > 0 && (
        <RatesGrid
          key={`${tab}-${ownerId}`}
          mode={tab}
          ownerId={ownerId}
          rows={rows}
          canSave={can(user.role, "masters.add")}
          labels={{
            product: t("product"),
            a: tab === "area" ? t("rate") : t("local_freight"),
            b: tab === "area" ? t("incentive") : t("mazdoori"),
            save: t("save"),
            saved: t("saved"),
          }}
        />
      )}
    </>
  );
}
