"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Découvrir", icon: "◎" },
  { href: "/lists", label: "Mes listes", icon: "☰" },
  { href: "/settings", label: "Réglages", icon: "⚙" },
];

export function Nav() {
  const pathname = usePathname();
  const active = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <>
      {/* Sidebar: tablette large et PC */}
      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col border-r border-border bg-surface p-5 md:flex">
        <span className="mb-8 font-serif text-xl font-semibold">BetterRead</span>
        <nav className="flex flex-col gap-1">
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active(i.href) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                active(i.href) ? "bg-accent/10 font-medium text-accent" : "text-muted hover:text-foreground"
              }`}
            >
              <span aria-hidden>{i.icon}</span>
              {i.label}
            </Link>
          ))}
        </nav>
      </aside>

      {/* Barre d'onglets: mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active(i.href) ? "page" : undefined}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${
              active(i.href) ? "text-accent" : "text-muted"
            }`}
          >
            <span aria-hidden className="text-lg leading-none">{i.icon}</span>
            {i.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
