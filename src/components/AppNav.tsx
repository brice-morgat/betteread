"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { UnreadBadge } from "@/components/UnreadBadge";
import { useSocialPulse } from "@/components/social/useSocialPulse";
import { badgeFor, isNavActive, splitPhoneTabs, type NavIcon, type NavItem } from "@/lib/navItems";
import { useVisualViewport } from "@/lib/useVisualViewport";

function Icon({ name, active }: { name: NavIcon | "more"; active: boolean }) {
  const common = {
    viewBox: "0 0 24 24",
    className: "h-6 w-6 shrink-0",
    fill: active ? "currentColor" : "none",
    fillOpacity: active ? 0.15 : undefined,
    stroke: "currentColor",
    strokeWidth: active ? 2 : 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "discover":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M15.5 8.5l-2 5-5 2 2-5z" />
        </svg>
      );
    case "reading":
      return (
        <svg {...common}>
          <path d="M12 6.5C10.5 5 8 4.5 4.5 4.5v13c3.5 0 6 .5 7.5 2 1.5-1.5 4-2 7.5-2v-13C16 4.5 13.5 5 12 6.5z" />
          <path d="M12 6.5v13" />
        </svg>
      );
    case "lists":
      return (
        <svg {...common}>
          <path d="M8 6h12M8 12h12M8 18h12" />
          <circle cx="4" cy="6" r="1" />
          <circle cx="4" cy="12" r="1" />
          <circle cx="4" cy="18" r="1" />
        </svg>
      );
    case "feed":
      return (
        <svg {...common}>
          <path d="M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-8l-4 3.5V16H5a1 1 0 01-1-1V6a1 1 0 011-1z" />
        </svg>
      );
    case "stats":
      return (
        <svg {...common}>
          <path d="M5 20V11M12 20V5M19 20v-6" />
        </svg>
      );
    case "profile":
      return (
        <svg {...common}>
          <circle cx="12" cy="8.5" r="3.5" />
          <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
        </svg>
      );
    case "more":
      return (
        <svg {...common}>
          <circle cx="5.5" cy="12" r="1.2" />
          <circle cx="12" cy="12" r="1.2" />
          <circle cx="18.5" cy="12" r="1.2" />
        </svg>
      );
  }
}

type Props = {
  items: NavItem[];
  /** Pastilles par id d'item (ex. { feed: 3 }). `feed` est ensuite tenu à jour par le sondage léger. */
  badges?: Record<string, number>;
};

export function AppNav({ items, badges: initialBadges }: Props) {
  const pathname = usePathname();
  const hasFeed = items.some((i) => i.id === "feed");
  const feed = useSocialPulse(initialBadges?.feed ?? 0, hasFeed);
  const badges = hasFeed ? { ...initialBadges, feed } : initialBadges;
  const { keyboardOpen } = useVisualViewport();
  const [moreOpen, setMoreOpen] = useState(false);
  const { tabs, overflow } = splitPhoneTabs(items);
  const moreActive = overflow.some((i) => isNavActive(i, pathname));

  // Réappui sur l'onglet actif: remonte en haut sans recharger.
  const onTap = (e: React.MouseEvent, item: NavItem) => {
    const here = pathname === item.href;
    if (!here || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  const link = (item: NavItem, variant: "bottom" | "rail" | "side") => {
    const active = isNavActive(item, pathname);
    const count = badgeFor(badges, item.id);
    const base = "relative flex items-center active:bg-border/40";
    const cls =
      variant === "bottom"
        ? `${base} h-14 min-w-16 flex-1 flex-col justify-center gap-0.5 text-[11px] ${active ? "text-accent font-medium" : "text-muted"}`
        : variant === "rail"
          ? `${base} min-h-14 w-full flex-col justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] ${active ? "bg-accent/10 font-medium text-accent" : "text-muted hover:text-foreground"}`
          : `${base} min-h-11 gap-3 rounded-lg px-3 py-2 text-sm ${active ? "bg-accent/10 font-medium text-accent" : "text-muted hover:text-foreground"}`;
    return (
      <Link
        key={item.id}
        href={item.href}
        onClick={(e) => onTap(e, item)}
        aria-current={active ? "page" : undefined}
        className={cls}
      >
        {variant === "bottom" && active && (
          <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-accent" />
        )}
        <span className="relative">
          <Icon name={item.icon} active={active} />
          {variant !== "side" && <UnreadBadge count={count} />}
        </span>
        <span className="max-w-full truncate">{item.label}</span>
        {variant === "side" && (
          <span className="relative ml-auto">
            <UnreadBadge count={count} inline />
          </span>
        )}
      </Link>
    );
  };

  const ariaLabel = "Navigation principale";
  return (
    <>
      {/* Téléphone (< 768 px): barre basse; masquée quand le clavier est ouvert */}
      <nav
        aria-label={ariaLabel}
        className={`fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 pb-[var(--safe-b)] pl-[var(--safe-l)] pr-[var(--safe-r)] backdrop-blur md:hidden ${keyboardOpen ? "hidden" : ""}`}
      >
        <ul className="mx-auto flex max-w-md">
          {tabs.map((i) => (
            <li key={i.id} className="flex flex-1">
              {link(i, "bottom")}
            </li>
          ))}
          {overflow.length > 0 && (
            <li className="flex flex-1">
              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-haspopup="dialog"
                className={`flex h-14 min-w-16 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] active:bg-border/40 ${moreActive ? "font-medium text-accent" : "text-muted"}`}
              >
                <Icon name="more" active={moreActive} />
                Plus
              </button>
            </li>
          )}
        </ul>
      </nav>

      {/* Tablette (768 à 1279 px): rail 80 px */}
      <nav
        aria-label={ariaLabel}
        className="fixed inset-y-0 left-0 z-30 hidden w-[calc(5rem+var(--safe-l))] flex-col gap-1 border-r border-border bg-surface pb-[var(--safe-b)] pl-[calc(var(--safe-l)+0.375rem)] pr-1.5 pt-[calc(var(--safe-t)+1rem)] md:flex xl:hidden"
      >
        <ul className="flex flex-col gap-1">
          {items.map((i) => (
            <li key={i.id}>{link(i, "rail")}</li>
          ))}
        </ul>
      </nav>

      {/* Bureau (>= 1280 px): barre latérale 224 px */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[calc(14rem+var(--safe-l))] flex-col border-r border-border bg-surface pb-[var(--safe-b)] pl-[calc(var(--safe-l)+1.25rem)] pr-5 pt-[calc(var(--safe-t)+1.25rem)] xl:flex">
        <span className="mb-8 font-serif text-xl font-semibold">BetterRead</span>
        <nav aria-label={ariaLabel}>
          <ul className="flex flex-col gap-1">
            {items.map((i) => (
              <li key={i.id}>{link(i, "side")}</li>
            ))}
          </ul>
        </nav>
      </aside>

      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Plus">
        <ul className="flex flex-col">
          {overflow.map((i) => (
            <li key={i.id}>
              <Link
                href={i.href}
                onClick={() => setMoreOpen(false)}
                aria-current={isNavActive(i, pathname) ? "page" : undefined}
                className={`flex min-h-14 items-center gap-3 border-b border-border/60 text-base active:bg-border/40 ${isNavActive(i, pathname) ? "text-accent" : ""}`}
              >
                <Icon name={i.icon} active={isNavActive(i, pathname)} />
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
