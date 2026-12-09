import Link from "next/link";
import { Icon } from "@/components/Icon";
import { RowActions } from "@/components/RowActions";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { getT } from "@/server/lang";
import type { Key } from "@/lib/i18n";

export default async function AccountsPage() {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const rows = await q<{
    id: number; code: string; name: string; type: number; report_group: string | null;
    is_control: boolean; is_cash: boolean; active: boolean;
  }>("SELECT id, code, name, type, report_group, is_control, is_cash, active FROM accounts ORDER BY code");
  const canEdit = can(user.role, "accounts.edit");
  return (
    <>
      <div className="toolbar"><h1 className="grow">{t("accounts")}</h1>{canEdit && <Link className="btn" href="/accounts/new"><Icon name="plus" />{t("add")}</Link>}</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t("code")}</th><th>{t("name")}</th><th>{t("type")}</th><th>{t("report_group")}</th><th></th>{canEdit && <th>{t("actions")}</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td className="num">{r.code}</td>
                <td><Link href={`/accounts/${r.id}`}>{r.name}</Link></td>
                <td>{t(`acct_type_${r.type}` as Key)}</td>
                <td>{r.report_group}</td>
                <td>{[r.is_control && "AR/AP", r.is_cash && t("is_cash")].filter(Boolean).join(" · ")}</td>
                {canEdit && <td><RowActions table="accounts" id={r.id} active={r.active} labels={{ activate: t("activate"), deactivate: t("deactivate"), delete: t("delete") }} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
