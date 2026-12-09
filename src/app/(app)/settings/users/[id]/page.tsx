import { notFound } from "next/navigation";
import { saveUserAction } from "@/app/actions";
import { MasterForm, type FieldDef } from "@/components/MasterForm";
import { ROLES } from "@/lib/permissions";
import type { Key } from "@/lib/i18n";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("admin");
  const { t } = await getT();
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew
    ? { role: "data_entry", active: true }
    : await one("SELECT id, username, name, role, active FROM users WHERE id = $1", [Number(id) || 0]);
  if (!row) notFound();
  const fields: FieldDef[] = [
    { name: "username", label: t("username"), required: true },
    { name: "name", label: t("name"), required: true },
    { name: "role", label: t("role"), kind: "select", required: true, options: ROLES.map((r) => ({ value: r, label: t(`role_${r}` as Key) })) },
    { name: "active", label: t("active"), kind: "checkbox" },
    { name: "password", label: isNew ? t("password") : t("password_new"), kind: "password", required: isNew },
  ];
  return (
    <>
      <h1>{t("users")} · {isNew ? t("add") : String(row.username)}</h1>
      <MasterForm fields={fields} values={row} action={saveUserAction} backHref="/settings/users"
        saveLabel={t("save")} cancelLabel={t("cancel")} savedLabel={t("saved")} />
    </>
  );
}
