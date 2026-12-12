import { redirect } from "next/navigation";
import { Icon } from "@/components/Icon";
import { LangSwitch } from "@/components/LangSwitch";
import { currentUser } from "@/server/auth";
import { getT, getTheme } from "@/server/lang";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await currentUser()) redirect("/dashboard");
  const { lang, t } = await getT();
  const theme = await getTheme();
  return (
    <main className="login">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}><span className="login-logo"><Icon name="products" size={30} /></span>{t("app_name")}</h1>
        <span style={{ display: "flex", gap: "0.4rem" }}><LangSwitch lang={lang} label={t("language")} /><ThemeToggle initial={theme} labels={{ dark: t("dark_mode"), light: t("light_mode") }} /></span>
      </div>
      <LoginForm
        labels={{ username: t("username"), password: t("password"), login: t("login"), invalid: t("login_invalid"), locked: t("login_locked") }}
      />
    </main>
  );
}
