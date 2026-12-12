import Link from "next/link";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/server/auth";
import { getT } from "@/server/lang";
import { listUsers } from "@/server/users";
import type { Key } from "@/lib/i18n";
import { can, GRANTABLE, type Role } from "@/lib/permissions";

export default async function UsersPage() {
  const user = await requireUser("admin");
  const { t } = await getT();
  const rows = await listUsers(user);
  return (
    <>
      <div className="toolbar"><h1 className="grow">{t("users")}</h1><Link className="btn" href="/settings/users/new"><Icon name="plus" />{t("add")}</Link></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("username")}</th><th>{t("name")}</th><th>{t("role")}</th><th>{t("permissions")}</th><th>{t("status")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td><Link href={`/settings/users/${r.id}`} dir="ltr">{r.username}</Link></td>
                <td>{r.name}</td>
                <td>{t(`role_${r.role}` as Key)}</td>
                <td className="perm-list">
                  {r.role === "admin" ? t("owner_all") : GRANTABLE.filter((p) => can({ role: r.role as Role, perms: r.permissions }, p))
                    .map((p) => <span key={p} className="chip">{t(`perm_${p}` as Key)}</span>)}
                </td>
                <td>{r.active ? t("active") : t("inactive")}{r.locked_until && r.locked_until > new Date() ? " 🔒" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
