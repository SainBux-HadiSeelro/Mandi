import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { LangSwitch } from "@/components/LangSwitch";
import { NavBar, type NavItem } from "@/components/NavBar";
import { can } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { getT, getTheme } from "@/server/lang";
import { ThemeToggle } from "@/components/ThemeToggle";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lang, t } = await getT();
  const theme = await getTheme();
  const all = can(user.role, "reports.all");
  const items: NavItem[] = [
    { href: "/dashboard", label: t("dashboard"), icon: "dashboard", color: "#0f766e" },
    { href: "/summaries", label: t("summaries"), icon: "summary", color: "#2563eb" },
    { href: "/challans", label: t("challans"), icon: "challan", color: "#ea580c" },
    { href: "/transfers", label: t("transfers_list"), icon: "transfer", color: "#7c3aed" },
    { href: "/bardana", label: t("bardana"), icon: "bardana", color: "#a16207" },
    { href: "/parties", label: t("parties"), icon: "parties", color: "#db2777" },
    { href: "/products", label: t("products"), icon: "products", color: "#16a34a" },
    { href: "/products/rates", label: t("rates"), icon: "rates", color: "#d97706" },
    { href: "/areas", label: t("areas"), icon: "areas", color: "#dc2626" },
    { href: "/accounts", label: t("accounts"), icon: "accounts", color: "#4f46e5" },
    ...(all ? [
      { href: "/cashbook", label: t("cashbook"), icon: "cashbook", color: "#059669" },
      { href: "/expenses", label: t("expenses"), icon: "expense", color: "#e11d48" },
      { href: "/vouchers", label: t("vouchers"), icon: "vouchers", color: "#0891b2" },
    ] satisfies NavItem[] : []),
    { href: "/reports", label: t("reports"), icon: "reports", color: "#9333ea" },
    ...(all ? [{ href: "/review", label: t("review"), icon: "review", color: "#0d9488" }] satisfies NavItem[] : []),
    ...(can(user.role, "admin") ? [{ href: "/settings", label: t("settings"), icon: "settings", color: "#475569" }] satisfies NavItem[] : []),
  ];
  return (
    <div className="shell">
      <aside className="side">
        <Link href="/dashboard" className="brand"><span className="brand-mark"><Icon name="products" size={26} /></span>{t("app_name")}</Link>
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
