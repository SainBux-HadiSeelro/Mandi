import Link from "next/link";
import { Pager, PAGE_SIZE, pageOf, str } from "@/components/Pager";
import { RowActions } from "@/components/RowActions";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ProductsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const sp = await searchParams;
  const page = pageOf(sp);
  const filters = { q: str(sp.q) };
  const params: unknown[] = [];
  let where = "";
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where = "WHERE p.name_ur ILIKE $1 OR p.name_en ILIKE $1 OR p.code ILIKE $1";
  }
  params.push(PAGE_SIZE + 1, (page - 1) * PAGE_SIZE);
  const rows = await q<{
    id: number; name_ur: string; name_en: string | null; code: string | null; category: string | null;
    packing: string | null; direction: string; muqadmi: string; active: boolean;
  }>(
    `SELECT p.id, p.name_ur, p.name_en, p.code, c.name AS category, k.name AS packing, p.direction, p.muqadmi, p.active
     FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN packings k ON k.id = p.packing_id
     ${where} ORDER BY p.active DESC, p.name_ur LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const canEdit = can(user.role, "masters.edit");
  return (
    <>
      <h1>{t("products")}</h1>
      <form className="toolbar">
        <div className="field grow"><label>{t("search")}</label><input name="q" defaultValue={filters.q} /></div>
        <button type="submit" className="secondary">{t("search")}</button>
        {can(user.role, "masters.add") && <Link className="btn" href="/products/new">{t("add")}</Link>}
      </form>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>{t("code")}</th><th>{t("name_ur")}</th><th>{t("name_en")}</th><th>{t("category")}</th><th>{t("packing")}</th><th>{t("direction")}</th><th className="num">{t("muqadmi")}</th>{canEdit && <th>{t("actions")}</th>}</tr>
          </thead>
          <tbody>
            {rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td>{r.code}</td>
                <td><Link href={`/products/${r.id}`}>{r.name_ur}</Link></td>
                <td>{r.name_en}</td>
                <td>{r.category}</td>
                <td>{r.packing}</td>
                <td>{t(r.direction === "incoming" ? "incoming" : "outgoing")}</td>
                <td className="num">{r.muqadmi}</td>
                {canEdit && <td><RowActions table="products" id={r.id} active={r.active} labels={{ activate: t("activate"), deactivate: t("deactivate"), delete: t("delete") }} /></td>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={filters} labels={{ prev: t("prev"), next: t("next"), page: t("page") }} />
    </>
  );
}
