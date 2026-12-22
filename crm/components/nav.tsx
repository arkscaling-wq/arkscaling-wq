"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; count?: number };
const on = (p: string, h: string) => (h === "/app" ? p === h : p.startsWith(h));
export function RailLinks({ items }: { items: NavItem[] }) {
  const p = usePathname();
  return <>{items.map((i) => <Link key={i.href} href={i.href} aria-current={on(p, i.href) ? "page" : undefined}>{i.label}{!!i.count && <span className="count">{i.count}</span>}</Link>)}</>;
}
export function Tabs({ items }: { items: NavItem[] }) {
  const p = usePathname(), known = items.slice(0, 4).some((i) => on(p, i.href));
  return <nav className="tabs" aria-label="Main">{items.map((i) => <Link key={i.href} href={i.href} aria-current={(i.href === "/app/more" ? !known : on(p, i.href)) ? "page" : undefined}>{i.label}{!!i.count && <span className="count">{i.count}</span>}</Link>)}</nav>;
}
