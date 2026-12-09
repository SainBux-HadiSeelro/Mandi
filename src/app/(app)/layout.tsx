import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { LangSwitch } from "@/components/LangSwitch";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { getT } from "@/server/lang";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lang, t } = await getT();
  return (
    <>
      <header className="topbar">
        <Link href="/dashboard" className="brand">{t("app_name")}</Link>
        <span>{user.name} · {t(`role_${user.role}`)}</span>
        <LangSwitch lang={lang} label={t("language")} />
        <form action={logoutAction}>
          <button type="submit" className="link">{t("logout")}</button>
        </form>
      </header>
      <nav className="nav">
        <Link href="/dashboard">{t("dashboard")}</Link>
        <Link href="/summaries">{t("summaries")}</Link>
        <Link href="/challans">{t("challans")}</Link>
        <Link href="/transfers">{t("transfers_list")}</Link>
        <Link href="/bardana">{t("bardana")}</Link>
        <Link href="/parties">{t("parties")}</Link>
        <Link href="/products">{t("products")}</Link>
        <Link href="/products/rates">{t("rates")}</Link>
        <Link href="/areas">{t("areas")}</Link>
        <Link href="/accounts">{t("accounts")}</Link>
        {can(user.role, "reports.all") && <Link href="/cashbook">{t("cashbook")}</Link>}
        {can(user.role, "reports.all") && <Link href="/vouchers">{t("vouchers")}</Link>}
        <Link href="/reports">{t("reports")}</Link>
        {can(user.role, "reports.all") && <Link href="/review">{t("review")}</Link>}
        {can(user.role, "admin") && <Link href="/settings">{t("settings")}</Link>}
      </nav>
      <main>{children}</main>
    </>
  );
}
