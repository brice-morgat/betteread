import { describe, expect, it } from "vitest";
import { badgeFor, getNavItems, isNavActive, NAV_ITEMS, splitPhoneTabs, type NavItem } from "./navItems";

const byId = (id: string) => NAV_ITEMS.find((i) => i.id === id)!;

describe("getNavItems", () => {
  it("n'expose que les items disponibles, dans l'ordre", () => {
    expect(getNavItems().map((i) => i.id)).toEqual(["discover", "reading", "lists", "stats", "settings"]);
  });
  it("active un item futur sans toucher à la liste", () => {
    expect(getNavItems({ feed: true }).map((i) => i.id)).toEqual(["discover", "reading", "lists", "feed", "stats", "settings"]);
  });
  it("peut désactiver un item", () => {
    expect(getNavItems({ reading: false }).map((i) => i.id)).not.toContain("reading");
  });
});

describe("isNavActive", () => {
  it("Découvrir: seulement la racine", () => {
    expect(isNavActive(byId("discover"), "/")).toBe(true);
    expect(isNavActive(byId("discover"), "/lists")).toBe(false);
    expect(isNavActive(byId("discover"), "/book/abc")).toBe(false);
  });
  it("Mes listes: la page et ses sous-pages, pas un préfixe voisin", () => {
    expect(isNavActive(byId("lists"), "/lists")).toBe(true);
    expect(isNavActive(byId("lists"), "/lists/xyz")).toBe(true);
    expect(isNavActive(byId("lists"), "/listsfoo")).toBe(false);
  });
  it("En cours: jamais actif (raccourci vers une ancre de Mes listes)", () => {
    expect(isNavActive(byId("reading"), "/lists")).toBe(false);
  });
  it("Réglages et profil futur", () => {
    expect(isNavActive(byId("settings"), "/settings")).toBe(true);
    expect(isNavActive(byId("settings"), "/profile")).toBe(true);
  });
  it("ignore la requête et l'ancre", () => {
    expect(isNavActive(byId("lists"), "/lists?x=1#lus")).toBe(true);
  });
});

describe("splitPhoneTabs", () => {
  it("sans dépassement: tous les items téléphone, aucun repli", () => {
    const r = splitPhoneTabs(getNavItems());
    expect(r.tabs.map((i) => i.id)).toEqual(["discover", "reading", "lists", "stats", "settings"]);
    expect(r.overflow).toEqual([]);
  });
  it("exclut les items phone:false de la barre", () => {
    const railOnly: NavItem = { ...byId("stats"), id: "rail-only", phone: false };
    const r = splitPhoneTabs([...getNavItems(), railOnly]);
    expect(r.tabs.map((i) => i.id)).toEqual(["discover", "reading", "lists", "stats", "settings"]);
    expect(r.overflow).toEqual([]);
  });
  it("au-delà de 5, le dernier onglet devient «Plus» avec les items restants", () => {
    const extra: NavItem = { id: "x", href: "/x", label: "X", icon: "stats", match: {}, phone: true, enabled: true };
    const r = splitPhoneTabs([...getNavItems({ feed: true }), extra]);
    expect(r.tabs).toHaveLength(4);
    expect(r.overflow.map((i) => i.id)).toEqual(["stats", "settings", "x"]);
  });
});

describe("badgeFor", () => {
  it("renvoie un entier positif, sinon 0", () => {
    expect(badgeFor({ feed: 3 }, "feed")).toBe(3);
    expect(badgeFor({ feed: 0 }, "feed")).toBe(0);
    expect(badgeFor({ feed: -2 }, "feed")).toBe(0);
    expect(badgeFor({ feed: 1.5 }, "feed")).toBe(0);
    expect(badgeFor(undefined, "feed")).toBe(0);
  });
});
