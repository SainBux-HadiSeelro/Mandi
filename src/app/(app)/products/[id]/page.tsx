import { notFound } from "next/navigation";
import { saveMasterAction } from "@/app/actions";
import { MasterForm, type FieldDef } from "@/components/MasterForm";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { categoryOptions, packingOptions } from "@/server/lookups";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew ? { direction: "outgoing", muqadmi: "0" } : await one("SELECT * FROM products WHERE id = $1", [Number(id) || 0]);
  if (!row) notFound();
  const fields: FieldDef[] = [
    { name: "name_ur", label: t("name_ur"), required: true },
    { name: "name_en", label: t("name_en") },
    { name: "code", label: t("code") },
    { name: "category_id", label: t("category"), kind: "select", options: await categoryOptions() },
    { name: "packing_id", label: t("packing"), kind: "select", options: await packingOptions() },
    {
      name: "direction", label: t("direction"), kind: "select", required: true,
      options: [{ value: "outgoing", label: t("outgoing") }, { value: "incoming", label: t("incoming") }],
    },
    { name: "muqadmi", label: t("muqadmi"), kind: "money" },
  ];
  const readOnly = isNew ? !can(user.role, "masters.add") : !can(user.role, "masters.edit");
  return (
    <>
      <h1>{t("products")} · {isNew ? t("add") : String(row.name_ur)}</h1>
      <MasterForm fields={fields} values={row} action={saveMasterAction.bind(null, "products")} backHref="/products"
        saveLabel={t("save")} cancelLabel={t("cancel")} savedLabel={t("saved")} readOnly={readOnly} />
    </>
  );
}
