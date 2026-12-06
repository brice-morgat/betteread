import { describe, expect, it } from "vitest";
import { capitalizeGenre, cleanGenres, genresFromCategories, mergeGenres } from "./genres";

describe("genres", () => {
  it("découpe les catégories Google sur « / » et dédoublonne sans casse", () => {
    expect(genresFromCategories(["Fiction / Romance / Historical", "Fiction / Romance / General"])).toEqual([
      "Fiction",
      "Romance",
      "Historical",
    ]);
  });

  it("retire General, les codes, les libellés trop longs et les sujets techniques", () => {
    const out = cleanGenres([
      "General",
      "Accessible book",
      "Protected DAISY",
      "In library",
      "Overdrive",
      "nyt:hardcover-fiction=2020-01-01",
      "OL12345W",
      "a".repeat(41),
      "Fantasy",
    ]);
    expect(out).toEqual(["Fantasy"]);
  });

  it("met la majuscule initiale sans toucher aux sigles ni aux casses mixtes", () => {
    expect(capitalizeGenre("science fiction")).toBe("Science fiction");
    expect(capitalizeGenre("LGBTQ+ fiction")).toBe("LGBTQ+ fiction");
    expect(capitalizeGenre("Young Adult")).toBe("Young Adult");
  });

  it("dédoublonne sans tenir compte des accents", () => {
    expect(cleanGenres(["Policier", "policier", "Fantastique", "fantastique"])).toEqual(["Policier", "Fantastique"]);
  });

  it("limite le nombre de sujets par source", () => {
    const many = Array.from({ length: 30 }, (_, i) => `Genre ${String.fromCharCode(65 + (i % 26))}${"x".repeat(i)}`);
    expect(cleanGenres(many)).toHaveLength(10);
  });

  it("fusionne par priorité, sans doublon, avec un plafond", () => {
    expect(mergeGenres([["Romance", "Fiction"], ["fiction", "Historical"], undefined])).toEqual([
      "Romance",
      "Fiction",
      "Historical",
    ]);
    const a = Array.from({ length: 10 }, (_, i) => `Alpha${"b".repeat(i)}`);
    const b = Array.from({ length: 10 }, (_, i) => `Beta${"c".repeat(i)}`);
    expect(mergeGenres([a, b])).toHaveLength(12);
  });

  it("renvoie une liste vide sans donnée", () => {
    expect(genresFromCategories(undefined)).toEqual([]);
    expect(mergeGenres([])).toEqual([]);
  });
});
