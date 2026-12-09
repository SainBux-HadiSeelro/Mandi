import Link from "next/link";

/** Server-side paging, 50 rows (spec 04). Keeps the other search params. */
export function Pager({
  page, hasNext, params, labels,
}: { page: number; hasNext: boolean; params: Record<string, string | undefined>; labels: { prev: string; next: string; page: string } }) {
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set("page", String(p));
    return `?${sp.toString()}`;
  };
  return (
    <div className="pager">
      {page > 1 && <Link href={href(page - 1)}>{labels.prev}</Link>}
      <span className="muted">
        {labels.page} {page}
      </span>
      {hasNext && <Link href={href(page + 1)}>{labels.next}</Link>}
    </div>
  );
}

export const PAGE_SIZE = 50;

export function pageOf(sp: Record<string, string | string[] | undefined>): number {
  const n = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function str(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim() : undefined;
}
