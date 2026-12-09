import { redirect } from "next/navigation";
import { LangSwitch } from "@/components/LangSwitch";
import { currentUser } from "@/server/auth";
import { getT } from "@/server/lang";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await currentUser()) redirect("/dashboard");
  const { lang, t } = await getT();
  return (
    <main className="login">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>{t("app_name")}</h1>
        <LangSwitch lang={lang} label={t("language")} />
      </div>
      <LoginForm
        labels={{ username: t("username"), password: t("password"), login: t("login"), invalid: t("login_invalid"), locked: t("login_locked") }}
      />
    </main>
  );
}
