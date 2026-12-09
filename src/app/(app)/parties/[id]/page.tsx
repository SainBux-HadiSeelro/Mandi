import { notFound } from "next/navigation";
import { saveMasterAction } from "@/app/actions";
import { MasterForm, type FieldDef } from "@/components/MasterForm";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { areaOptions, localityOptions } from "@/server/lookups";

export default async function PartyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("masters.view");
  const { t } = await getT();
  const { id } = await params;
  const isNew = id === "new";
  const row = isNew
    ? { is_customer: true, include_in_ar: true }
    : await one("SELECT * FROM parties WHERE id = $1", [Number(id) || 0]);
  if (!row) notFound();

  const fields: FieldDef[] = [
    { name: "name", label: t("name"), required: true },
    { name: "code", label: t("code") },
    { name: "is_customer", label: t("is_customer"), kind: "checkbox" },
    { name: "is_supplier", label: t("is_supplier"), kind: "checkbox" },
    { name: "area_id", label: t("area"), kind: "select", options: await areaOptions() },
    { name: "locality_id", label: t("locality"), kind: "select", options: await localityOptions() },
    { name: "contact_name", label: t("contact_name") },
    { name: "address", label: t("address") },
    { name: "city", label: t("city") },
    { name: "mobile", label: t("mobile"), kind: "tel" },
    { name: "whatsapp", label: t("whatsapp"), kind: "tel", placeholder: "923001234567" },
    { name: "phone", label: t("phone"), kind: "tel" },
    { name: "phone2", label: t("phone2"), kind: "tel" },
    { name: "include_in_ar", label: t("include_in_ar"), kind: "checkbox" },
    { name: "default_return_rate", label: t("default_return_rate"), kind: "money" },
    { name: "default_local_freight", label: t("default_local_freight"), kind: "money" },
    { name: "default_mazdoori", label: t("default_mazdoori"), kind: "money" },
    { name: "business_type", label: t("business_type") },
  ];
  const readOnly = isNew ? !can(user.role, "masters.add") : !can(user.role, "masters.edit");

  return (
    <>
      <h1>{t("parties")} · {isNew ? t("add") : String(row.name)}</h1>
      <MasterForm
        fields={fields}
        values={row}
        action={saveMasterAction.bind(null, "parties")}
        backHref="/parties"
        saveLabel={t("save")} cancelLabel={t("cancel")} savedLabel={t("saved")}
        readOnly={readOnly}
      />
    </>
  );
}
