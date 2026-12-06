import { describe, expect, it } from "vitest";
import { LIST_TEMPLATES } from "../data/listTemplates";
import { bookCount, mosaicCovers, sortItems, titleKey } from "./listSort";
import { listName } from "./library";

const item = (title: string, author: string, day: number) => ({
  title,
  authors: [author],
  addedAt: new Date(2026, 0, day),
});

describe("sortItems", () => {
  const items = [
    item("L'Étranger", "Albert Camus", 2),
    item("Germinal", "Émile Zola", 3),
    item("Dune", "Frank Herbert", 1),
  ];
  it("par titre: articles et accents ignorés", () => {
    expect(sortItems(items, "title").map((i) => i.title)).toEqual(["Dune", "L'Étranger", "Germinal"]);
  });
  it("par auteur: nom de famille puis titre", () => {
    const l = [...items, item("La Peste", "Albert Camus", 4)];
    expect(sortItems(l, "author").map((i) => i.title)).toEqual(["L'Étranger", "La Peste", "Dune", "Germinal"]);
  });
  it("ajout: plus récent d'abord", () => {
    expect(sortItems(items, "added").map((i) => i.title)).toEqual(["Germinal", "L'Étranger", "Dune"]);
  });
  it("stable et sans effet sur l'entrée", () => {
    const same = [item("Dune", "A B", 1), item("Dune", "C D", 1)];
    expect(sortItems(same, "title")).toEqual(same);
    const copy = [...items];
    sortItems(items, "title");
    expect(items).toEqual(copy);
  });
  it("titleKey ne vide pas un titre réduit à un article", () => {
    expect(titleKey("The")).toBe("the");
    expect(titleKey("The Hobbit")).toBe("hobbit");
  });
});

describe("mosaïque et libellés", () => {
  it("prend les 4 premières couvertures, complète par des tuiles vides", () => {
    expect(mosaicCovers([{ coverUrl: "a" }, { coverUrl: null }, { coverUrl: "b" }], 4)).toEqual(["a", "b", null, null]);
    expect(mosaicCovers(Array.from({ length: 9 }, (_, i) => ({ coverUrl: `c${i}` })))).toHaveLength(4);
  });
  it("pluriel", () => {
    expect([0, 1, 2].map(bookCount)).toEqual(["0 livre", "1 livre", "2 livres"]);
  });
});

describe("thèmes de départ", () => {
  it("noms uniques, ≤ 60 caractères, non réservés, description ≤ 500", () => {
    const names = LIST_TEMPLATES.map((t) => t.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const t of LIST_TEMPLATES) {
      expect(t.name.length).toBeLessThanOrEqual(60);
      expect(listName(t.name)).toBe(t.name);
      expect(t.description.length).toBeLessThanOrEqual(500);
    }
    expect(names).toContain("médiéval");
  });
});
