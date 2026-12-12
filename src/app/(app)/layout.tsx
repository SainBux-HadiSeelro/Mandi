import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { LangSwitch } from "@/components/LangSwitch";
import { NavBar, type NavItem } from "@/components/NavBar";
import { can, homeFor, type Permission } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { getT, getTheme } from "@/server/lang";
import { ThemeToggle } from "@/components/ThemeToggle";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lang, t } = await getT();
  const theme = await getTheme();
  const items = ([
    { href: "/dashboard", label: t("dashboard"), icon: "dashboard", color: "#0f766e", perm: "summary.view" },
    { href: "/summaries", label: t("summaries"), icon: "summary", color: "#2563eb", perm: "summary.view" },
    { href: "/challans", label: t("challans"), icon: "challan", color: "#ea580c", perm: "summary.view" },
    { href: "/transfers", label: t("transfers_list"), icon: "transfer", color: "#7c3aed", perm: "summary.view" },
    { href: "/bardana", label: t("bardana"), icon: "bardana", color: "#a16207", perm: "summary.view" },
    { href: "/parties", label: t("parties"), icon: "parties", color: "#db2777", perm: "masters.view" },
    { href: "/products", label: t("products"), icon: "products", color: "#16a34a", perm: "masters.view" },
    { href: "/products/rates", label: t("rates"), icon: "rates", color: "#d97706", perm: "masters.view" },
    { href: "/areas", label: t("areas"), icon: "areas", color: "#dc2626", perm: "masters.view" },
    { href: "/accounts", label: t("accounts"), icon: "accounts", color: "#4f46e5", perm: "masters.view" },
    { href: "/cashbook", label: t("cashbook"), icon: "cashbook", color: "#059669", perm: "reports.all" },
    { href: "/expenses", label: t("expenses"), icon: "expense", color: "#e11d48", perm: "reports.all" },
    { href: "/vouchers", label: t("vouchers"), icon: "vouchers", color: "#0891b2", perm: "reports.all" },
    { href: "/reports", label: t("reports"), icon: "reports", color: "#9333ea", perm: "reports.bills" },
    { href: "/review", label: t("review"), icon: "review", color: "#0d9488", perm: "reports.all" },
    { href: "/settings", label: t("settings"), icon: "settings", color: "#475569", perm: "admin" },
  ] satisfies (NavItem & { perm: Permission })[])
    .filter((i) => can(user, i.perm))
    .map(({ perm: _perm, ...i }): NavItem => i);
  return (
    <div className="shell">
      <aside className="side">
        <Link href={homeFor(user) ?? "/dashboard"} className="brand"><span className="brand-mark"><Icon name="products" size={26} /></span>{t("app_name")}</Link>
        <div className="side-tools">
          <span className="who"><Icon name="user" size={18} />{user.name} · {t(`role_${user.role}`)}</span>
          <form action={logoutAction}>
            <button type="submit" className="link"><Icon name="logout" size={18} />{t("logout")}</button>
          </form>
        </div>
        <NavBar items={items} />
      </aside>
      <main>
        <div className="topline">
          <LangSwitch lang={lang} label={t("language")} />
          <ThemeToggle initial={theme} labels={{ dark: t("dark_mode"), light: t("light_mode") }} />
        </div>
        {children}
      </main>
    </div>
  );
}
