import { requireUser } from "@/server/auth";
import { one } from "@/server/db";
import { getT } from "@/server/lang";

export default async function Dashboard() {
  const user = await requireUser();
  const { t } = await getT();
  const c = await one<{ parties: number; products: number; areas: number }>(
    `SELECT (SELECT count(*) FROM parties WHERE active)::int AS parties,
            (SELECT count(*) FROM products WHERE active)::int AS products,
            (SELECT count(*) FROM areas WHERE active)::int AS areas`,
  );
  return (
    <>
      <h1>{t("welcome")}، {user.name}</h1>
      <div className="cards">
        <div className="stat"><div className="label">{t("parties")}</div><div className="value num">{c?.parties}</div></div>
        <div className="stat"><div className="label">{t("products")}</div><div className="value num">{c?.products}</div></div>
        <div className="stat"><div className="label">{t("areas")}</div><div className="value num">{c?.areas}</div></div>
      </div>
    </>
  );
}
