import Link from "next/link";
import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { RowActions } from "@/components/RowActions";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import { areaOptions } from "@/server/lookups";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function PartiesPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const filters = { q: str(sp.q), kind: str(sp.kind), area: str(sp.area) };

  const where: string[] = [];
  const params: unknown[] = [];
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(p.name ILIKE $${params.length} OR p.code ILIKE $${params.length} OR p.mobile ILIKE $${params.length})`);
  }
  if (filters.kind === "customer") where.push("p.is_customer");
  if (filters.kind === "supplier") where.push("p.is_supplier");
  if (filters.area) {
    params.push(Number(filters.area));
    where.push(`p.area_id = $${params.length}`);
  }
  params.push(PAGE_SIZE + 1, (page - 1) * PAGE_SIZE);
  const rows = await q<{
    id: number; code: string | null; name: string; area: string | null; mobile: string | null;
    is_customer: boolean; is_supplier: boolean; active: boolean;
  }>(
    `SELECT p.id, p.code, p.name, a.name AS area, COALESCE(p.mobile, p.phone) AS mobile, p.is_customer, p.is_supplier, p.active
     FROM parties p LEFT JOIN areas a ON a.id = p.area_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY p.active DESC, p.name LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const areas = await areaOptions();
  const canEdit = can(user.role, "masters.edit");

  return (
    <>
      <h1>{t("parties")}</h1>
      <form className="toolbar">
        <div className="field grow"><label>{t("search")}</label><input name="q" defaultValue={filters.q} /></div>
        <div className="field">
          <label>{t("type")}</label>
          <select name="kind" defaultValue={filters.kind ?? ""}>
            <option value="">{t("all")}</option>
            <option value="customer">{t("is_customer")}</option>
            <option value="supplier">{t("is_supplier")}</option>
          </select>
        </div>
        <div className="field">
          <label>{t("area")}</label>
          <select name="area" defaultValue={filters.area ?? ""}>
            <option value="">{t("all")}</option>
            {areas.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </div>
        <button type="submit" className="secondary">{t("search")}</button>
        {can(user.role, "masters.add") && <Link className="btn" href="/parties/new">{t("add")}</Link>}
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>{t("code")}</th><th>{t("name")}</th><th>{t("type")}</th><th>{t("area")}</th><th>{t("mobile")}</th>{canEdit && <th>{t("actions")}</th>}</tr>
          </thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td>{r.code}</td>
                <td><Link href={`/parties/${r.id}`}>{r.name}</Link> · <Link href={`/ledger/${r.id}`} className="muted">{t("khata")}</Link></td>
                <td>{[r.is_customer && t("is_customer"), r.is_supplier && t("is_supplier")].filter(Boolean).join("، ")}</td>
                <td>{r.area}</td>
                <td className="num">{r.mobile}</td>
                {canEdit && (
                  <td><RowActions table="parties" id={r.id} active={r.active} labels={{ activate: t("activate"), deactivate: t("deactivate"), delete: t("delete") }} /></td>
                )}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={filters} labels={{ prev: t("prev"), next: t("next"), page: t("page") }} />
    </>
  );
}
