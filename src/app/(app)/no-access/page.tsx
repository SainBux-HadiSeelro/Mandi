import Link from "next/link";
import { homeFor } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { getT } from "@/server/lang";

export default async function NoAccess() {
  const user = await requireUser();
  const { t } = await getT();
  const home = homeFor(user);
  return (
    <>
      <h1>{t("no_access")}</h1>
      <div className="msg error">{t("no_access_hint")}</div>
      {home && <Link className="btn" href={home}>{t("go_back")}</Link>}
    </>
  );
}
