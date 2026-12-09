"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./Icon";

export interface NavItem { href: string; label: string; icon: IconName; color: string }

/** Main menu: one coloured icon per section, the current section highlighted. */
export function NavBar({ items }: { items: NavItem[] }) {
  const path = usePathname();
  // The longest matching href wins, so /products/rates does not also light up /products.
  const active = items
    .filter((i) => path === i.href || path.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="nav">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={i.href === active ? "active" : undefined}
          style={{ "--c": i.color } as React.CSSProperties} aria-current={i.href === active ? "page" : undefined}>
          <span className="nav-icon"><Icon name={i.icon} size={16} /></span>
          <span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}
