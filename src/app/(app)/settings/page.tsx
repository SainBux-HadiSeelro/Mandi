import Link from "next/link";
import { Icon } from "@/components/Icon";
import { labels } from "@/lib/i18n";
import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";
import { SettingsForm } from "./SettingsForm";

export default async function SettingsPage() {
  await requireUser("admin");
  const { lang, t } = await getT();
  const s = await one<Record<string, string | null>>(
    "SELECT firm_name_ur, firm_name_en, address_ur, address_en, bill_header, bill_footer, locked_until FROM settings WHERE id = 1");
  return (
    <>
      <h1>{t("settings")}</h1>
      <SettingsForm values={s ?? {}} L={labels(lang)} />
      <div className="actions">
        <Link className="btn secondary" href="/settings/users"><Icon name="parties" />{t("users")}</Link>
        <a className="btn secondary" href="/api/pdf/backup" target="_blank" rel="noreferrer"><Icon name="pdf" />{t("backup")}</a>
      </div>
    </>
  );
}
