import { describe, expect, it, vi } from "vitest";

// library.ts importe la base et les fournisseurs: on isole la logique pure.
vi.mock("./db", () => ({ db: {} }));
vi.mock("./providers/aggregate", () => ({ getBookById: vi.fn() }));

import { clampPercent, computeProgress, listName } from "./library";
import { isNoise } from "./providers/googlebooks";

describe("computeProgress", () => {
  it("déduit le pourcentage depuis la page", () => {
    expect(computeProgress({ currentPage: 150 }, 300)).toEqual({ currentPage: 150, percent: 50 });
  });

  it("déduit la page depuis le pourcentage", () => {
    expect(computeProgress({ percent: 25 }, 400)).toEqual({ currentPage: 100, percent: 25 });
  });

  it("plafonne la page au nombre de pages du livre", () => {
    expect(computeProgress({ currentPage: 999 }, 300)).toEqual({ currentPage: 300, percent: 100 });
  });

  it("garde le pourcentage quand le nombre de pages est inconnu", () => {
    expect(computeProgress({ percent: 40 }, null)).toEqual({ currentPage: 0, percent: 40 });
  });

  it("borne les valeurs aberrantes", () => {
    expect(clampPercent(150)).toBe(100);
    expect(clampPercent(-5)).toBe(0);
    expect(computeProgress({ currentPage: -10 }, 200).currentPage).toBe(0);
  });
});

describe("isNoise (filtre des résultats Google)", () => {
  it.each([
    "La Horde du Contrevent d'Alain Damasio (Fiche de lecture)",
    "Résumé complet de Dune",
    "Study Guide: 1984",
    "Revue critique d'histoire et de littérature",
  ])("écarte %s", (t) => expect(isNoise(t)).toBe(true));

  it.each(["La Horde du Contrevent", "Dune", "Le Résumé de tout"])("garde %s", (t) =>
    expect(isNoise(t)).toBe(false),
  );
});

describe("listName", () => {
  it.each(["Lus", "à lire", " En cours "])("écarte le nom de statut «%s»", (name) => {
    expect(listName(name)).toBe(`${name.trim()} (liste)`);
  });

  it("laisse les autres noms intacts", () => {
    expect(listName("Lus en vacances")).toBe("Lus en vacances");
  });
});
