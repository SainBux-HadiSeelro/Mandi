import { notFound } from "next/navigation";
import { saveMasterAction } from "@/app/actions";
import { MasterForm, type FieldDef } from "@/components/MasterForm";
import type { Key } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { accountOptions } from "@/server/lookups";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew ? { type: 6 } : await one("SELECT * FROM accounts WHERE id = $1", [Number(id) || 0]);
  if (!row) notFound();
  const fields: FieldDef[] = [
    { name: "code", label: t("code"), required: true },
    { name: "name", label: t("name"), required: true },
    {
      name: "type", label: t("type"), kind: "select", required: true,
      options: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: `${n} · ${t(`acct_type_${n}` as Key)}` })),
    },
    { name: "report_group", label: t("report_group") },
    { name: "parent_id", label: t("parent"), kind: "select", options: (await accountOptions()).filter((o) => o.value !== row.id) },
    { name: "is_control", label: t("is_control"), kind: "checkbox" },
    { name: "is_cash", label: t("is_cash"), kind: "checkbox" },
  ];
  return (
    <>
      <h1>{t("accounts")} · {isNew ? t("add") : `${row.code} ${row.name}`}</h1>
      <MasterForm fields={fields} values={row} action={saveMasterAction.bind(null, "accounts")} backHref="/accounts"
        saveLabel={t("save")} cancelLabel={t("cancel")} savedLabel={t("saved")} readOnly={!can(user.role, "accounts.edit")} />
    </>
  );
}
