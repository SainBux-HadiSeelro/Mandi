import { notFound } from "next/navigation";
import { saveMasterAction } from "@/app/actions";
import { MasterForm, type FieldDef } from "@/components/MasterForm";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { regionOptions } from "@/server/lookups";

const TABLES = { region: "regions", area: "areas", locality: "localities" } as const;

export default async function PlacePage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const { kind, id } = await params;
  const table = TABLES[kind as keyof typeof TABLES];
  if (!table) notFound();
  const isNew = id === "new";
  const row = isNew ? { include_in_ar: true } : await one(`SELECT * FROM ${table} WHERE id = $1`, [Number(id) || 0]);
  if (!row) notFound();

  let fields: FieldDef[];
  if (table === "regions") {
    fields = [
      { name: "name", label: t("name"), required: true },
      { name: "work_day", label: t("work_day") },
      { name: "include_in_ar", label: t("include_in_ar"), kind: "checkbox" },
    ];
  } else if (table === "areas") {
    fields = [
      { name: "name", label: t("name"), required: true },
      { name: "code", label: t("code") },
      { name: "region_id", label: t("region"), kind: "select", options: await regionOptions() },
    ];
  } else {
    fields = [{ name: "name", label: t("name"), required: true }];
  }
  const readOnly = isNew ? !can(user.role, "masters.add") : !can(user.role, "masters.edit");
  const title = { regions: t("regions"), areas: t("areas"), localities: t("localities") }[table];
  return (
    <>
      <h1>{title} · {isNew ? t("add") : String(row.name)}</h1>
      <MasterForm fields={fields} values={row} action={saveMasterAction.bind(null, table)} backHref="/areas"
        saveLabel={t("save")} cancelLabel={t("cancel")} savedLabel={t("saved")} readOnly={readOnly} />
    </>
  );
}
