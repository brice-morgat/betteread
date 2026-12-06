/** Liste d'items de navigation (pure, testée). Sert aux trois variantes d'AppNav: barre basse, rail, barre latérale. */

export type NavIcon = "discover" | "reading" | "lists" | "feed" | "stats" | "profile";

export type NavItem = {
  id: string;
  href: string;
  label: string;
  icon: NavIcon;
  /** Préfixes de chemin pour lesquels l'item est actif. Vide: jamais actif (ex. raccourci vers une ancre). */
  match: { exact?: string[]; prefix?: string[] };
  /** Présent dans la barre basse (téléphone). Sinon seulement dans le rail et la barre latérale. */
  phone: boolean;
  /** Route disponible (les items futurs restent déclarés mais masqués tant que leur lot n'est pas livré). */
  enabled: boolean;
};

/** Nombre maximal d'onglets dans la barre basse (le dernier devient «Plus» au-delà). */
export const MAX_PHONE_TABS = 5;

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "discover", href: "/", label: "Découvrir", icon: "discover", match: { exact: ["/"] }, phone: true, enabled: true },
  // Pas de route /reading pour l'instant: raccourci vers la section «En cours» de Mes listes (jamais actif, c'est Mes listes qui l'est).
  // Hors barre basse depuis l'arrivée du Fil (cinq onglets au plus); reste dans le rail et la barre latérale.
  { id: "reading", href: "/lists#en-cours", label: "En cours", icon: "reading", match: {}, phone: false, enabled: true },
  { id: "lists", href: "/lists", label: "Mes listes", icon: "lists", match: { prefix: ["/lists"] }, phone: true, enabled: true },
  // Lot social: onglet Fil (activité des amis + notifications) avec pastille de non-lus (badges.feed).
  { id: "feed", href: "/feed", label: "Fil", icon: "feed", match: { prefix: ["/feed"] }, phone: true, enabled: true },
  { id: "stats", href: "/stats", label: "Progrès", icon: "stats", match: { prefix: ["/stats", "/ranking"] }, phone: true, enabled: true },
  { id: "settings", href: "/settings", label: "Réglages", icon: "profile", match: { prefix: ["/settings", "/profile"] }, phone: true, enabled: true },
];

/** Items activés. `enabledIds` permet d'activer des items futurs sans toucher à la liste (ex. { feed: true }). */
export function getNavItems(
  enable: Record<string, boolean> = {},
  all: readonly NavItem[] = NAV_ITEMS,
): NavItem[] {
  return all.filter((i) => (enable[i.id] ?? i.enabled));
}

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** Vrai si l'item correspond à la page courante. */
export function isNavActive(item: NavItem, pathname: string): boolean {
  const path = pathname.split(/[?#]/)[0] || "/";
  if (item.match.exact?.includes(path)) return true;
  return !!item.match.prefix?.some((p) => underPrefix(path, p));
}

/** Répartition de la barre basse: onglets visibles et, au-delà de MAX_PHONE_TABS, entrées reportées dans «Plus». */
export function splitPhoneTabs(
  items: readonly NavItem[],
  max: number = MAX_PHONE_TABS,
): { tabs: NavItem[]; overflow: NavItem[] } {
  const phone = items.filter((i) => i.phone);
  if (phone.length <= max) return { tabs: phone, overflow: [] };
  return { tabs: phone.slice(0, max - 1), overflow: [...phone.slice(max - 1), ...items.filter((i) => !i.phone)] };
}

/** Pastille d'un item: entier positif, sinon rien. */
export function badgeFor(badges: Record<string, number> | undefined, id: string): number {
  const n = badges?.[id];
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}
