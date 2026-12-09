import Link from "next/link";
import { RowActions } from "@/components/RowActions";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";

export default async function AreasPage() {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const [regions, areas, localities] = await Promise.all([
    q<{ id: number; name: string; include_in_ar: boolean; work_day: string | null; active: boolean }>(
      "SELECT id, name, include_in_ar, work_day, active FROM regions ORDER BY active DESC, name"),
    q<{ id: number; code: string | null; name: string; region: string | null; active: boolean }>(
      "SELECT a.id, a.code, a.name, r.name AS region, a.active FROM areas a LEFT JOIN regions r ON r.id = a.region_id ORDER BY a.active DESC, a.name"),
    q<{ id: number; name: string; active: boolean }>("SELECT id, name, active FROM localities ORDER BY active DESC, name"),
  ]);
  const canAdd = can(user.role, "masters.add");
  const canEdit = can(user.role, "masters.edit");
  const labels = { activate: t("activate"), deactivate: t("deactivate"), delete: t("delete") };
  return (
    <>
      <h1>{t("areas")}</h1>

      <div className="toolbar"><h2 className="grow">{t("areas")}</h2>{canAdd && <Link className="btn" href="/areas/area/new">{t("add")}</Link>}</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("code")}</th><th>{t("name")}</th><th>{t("region")}</th>{canEdit && <th>{t("actions")}</th>}</tr></thead>
          <tbody>
            {areas.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td>{r.code}</td><td><Link href={`/areas/area/${r.id}`}>{r.name}</Link></td><td>{r.region}</td>
                {canEdit && <td><RowActions table="areas" id={r.id} active={r.active} labels={labels} /></td>}
              </tr>
            ))}
            {areas.length === 0 && <tr><td colSpan={4} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="toolbar"><h2 className="grow">{t("regions")}</h2>{canAdd && <Link className="btn" href="/areas/region/new">{t("add")}</Link>}</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("name")}</th><th>{t("include_in_ar")}</th><th>{t("work_day")}</th>{canEdit && <th>{t("actions")}</th>}</tr></thead>
          <tbody>
            {regions.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td><Link href={`/areas/region/${r.id}`}>{r.name}</Link></td><td>{r.include_in_ar ? "✓" : ""}</td><td>{r.work_day}</td>
                {canEdit && <td><RowActions table="regions" id={r.id} active={r.active} labels={labels} /></td>}
              </tr>
            ))}
            {regions.length === 0 && <tr><td colSpan={4} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="toolbar"><h2 className="grow">{t("localities")}</h2>{canAdd && <Link className="btn" href="/areas/locality/new">{t("add")}</Link>}</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("name")}</th>{canEdit && <th>{t("actions")}</th>}</tr></thead>
          <tbody>
            {localities.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td><Link href={`/areas/locality/${r.id}`}>{r.name}</Link></td>
                {canEdit && <td><RowActions table="localities" id={r.id} active={r.active} labels={labels} /></td>}
              </tr>
            ))}
            {localities.length === 0 && <tr><td colSpan={2} className="muted">{t("no_rows")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
