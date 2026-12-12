import { notFound } from "next/navigation";
import { saveUserAction } from "@/app/actions";
import { labels } from "@/lib/i18n";
import type { Role } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { UserForm } from "./UserForm";

type Row = { id?: number; username?: string; name?: string; role: Role; active: boolean; permissions: string[] | null };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("admin");
  const { lang, t } = await getT();
  const { id } = await params;
  const isNew = id === "new";
  const row: Row | undefined = isNew
    ? { role: "data_entry", active: true, permissions: null }
    : await one<Row>("SELECT id, username, name, role, active, permissions FROM users WHERE id = $1", [Number(id) || 0]);
  if (!row) notFound();
  return (
    <>
      <h1>{t("users")} · {isNew ? t("add") : String(row.username)}</h1>
      <UserForm values={row} isNew={isNew} action={saveUserAction} L={labels(lang)} />
    </>
  );
}
