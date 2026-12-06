import { describe, expect, it } from "vitest";
import {
  buildCondense,
  composeFromTemplate,
  condenseInputFrom,
  defaultChapter,
  hasCondenseMaterial,
  pickHighlights,
  suggestRating,
  type CondenseChapter,
} from "./condense";

const ch = (chapter: number, rating: number | null, notes: CondenseChapter["notes"] = [], review: string | null = null): CondenseChapter => ({
  chapter,
  title: `Chapitre ${chapter}`,
  rating,
  review,
  notes,
});
const note = (content: string, page: number | null = null, isQuote = false) => ({ content, page, isQuote });

describe("buildCondense", () => {
  it("aucune note: texte vide, aucune statistique", () => {
    const c = buildCondense({ chapters: [], loose: [] });
    expect(c).toEqual({ perChapter: [], average: null, best: null, worst: null, quotes: [], text: "" });
    expect(hasCondenseMaterial({ chapters: [], loose: [] })).toBe(false);
  });

  it("tri numérique (10 après 2), moyenne et extrêmes", () => {
    const c = buildCondense({ chapters: [ch(10, 5), ch(1, 4), ch(2, 2)], loose: [] });
    expect(c.perChapter.map((x) => x.chapter)).toEqual([1, 2, 10]);
    expect(c.average).toBe(3.67);
    expect([c.best, c.worst]).toEqual([10, 2]);
    expect(c.text).toContain("Note moyenne de mes chapitres: 3,67/5; chapitre le mieux noté: 10; le moins bien noté: 2");
    expect(c.text.indexOf("Chapitre 2")).toBeLessThan(c.text.indexOf("Chapitre 10"));
  });

  it("citations avec page, une seule fois, sans les répéter dans le chapitre", () => {
    const c = buildCondense({
      chapters: [ch(3, null, [note("Une idée"), note("Belle phrase", 42, true)], "Mon avis du 3")],
      loose: [note("Hors chapitre", 7, true), note("Remarque libre")],
    });
    expect(c.quotes.map((q) => [q.content, q.page, q.chapter])).toEqual([
      ["Belle phrase", 42, 3],
      ["Hors chapitre", 7, null],
    ]);
    expect(c.text).toBe(
      ["Chapitre 3\nMon avis du 3\n- Une idée", "Autres notes\n- Remarque libre", "Citations\n- « Belle phrase » (p. 42)\n- « Hors chapitre » (p. 7)"].join("\n\n"),
    );
    expect(c.average).toBeNull();
  });

  it("conserve les marqueurs de spoiler", () => {
    expect(buildCondense({ chapters: [ch(1, null, [note("Il meurt ||à la fin||")])], loose: [] }).text).toContain("||à la fin||");
  });
});

describe("condenseInputFrom", () => {
  it("regroupe les notes, ajoute mes avis de chapitre, garde les notes sans chapitre", () => {
    const at = (i: number) => `2026-01-0${i}T00:00:00Z`;
    const input = condenseInputFrom(
      [
        { content: "b", page: null, isQuote: false, chapter: 2, createdAt: at(2) },
        { content: "a", page: null, isQuote: false, chapter: 2, createdAt: at(1) },
        { content: "libre", page: 3, isQuote: false, chapter: null, createdAt: at(3) },
      ],
      [{ chapter: 5, rating: 4, content: " Super " }, { chapter: 6, rating: null, content: "" }],
      ["", "Le départ"],
    );
    expect(input.chapters.map((c) => [c.chapter, c.title, c.notes.map((n) => n.content), c.rating, c.review])).toEqual([
      [2, "Le départ", ["a", "b"], null, null],
      [5, "Chapitre 5", [], 4, "Super"],
    ]);
    expect(input.loose).toEqual([{ content: "libre", page: 3, isQuote: false }]);
    expect(hasCondenseMaterial(input)).toBe(true);
  });
});

describe("suggestRating", () => {
  it("arrondit au quart d'étoile", () => {
    expect(suggestRating([4, 4, 5])).toBe(4.25);
    expect(suggestRating([0.1])).toBe(0.25);
    expect(suggestRating([null, 3])).toBe(3);
  });
  it("aucune note: null", () => expect(suggestRating([])).toBeNull());
});

describe("composeFromTemplate", () => {
  it("ordre fixe, champs vides omis, texte stable", () => {
    expect(
      composeFromTemplate({
        liked: " Les personnages ",
        disliked: "",
        chapter: "Chapitre 7",
        chapterWhy: "",
        quote: { content: "Tout passe", page: 12 },
        recommend: "Aux amateurs de SF",
      }),
    ).toBe("Ce que j'ai aimé\nLes personnages\n\nChapitre marquant: Chapitre 7\n\nCitation à garder\n« Tout passe » (p. 12)\n\nJe le recommande à\nAux amateurs de SF");
    expect(composeFromTemplate({ liked: "", disliked: "", chapter: "", chapterWhy: "x", quote: null, recommend: " " })).toBe("");
  });
});

describe("pickHighlights / defaultChapter", () => {
  const input = {
    chapters: [ch(2, 3, [note("courte"), note("une note bien plus longue")]), ch(1, 3, [note("cit", 5, true)]), ch(4, 5)],
    loose: [note("une note bien plus longue")],
  };
  it("déterministe, borné, égalités au chapitre croissant", () => {
    const h = pickHighlights(input, 4);
    expect(h).toHaveLength(4);
    expect(h.map((x) => [x.kind, x.chapter])).toEqual([
      ["chapter", 4],
      ["quote", 1],
      ["note", 2],
      ["note", null],
    ]);
    expect(pickHighlights(input, 4)).toEqual(h);
    expect(pickHighlights(input, 0)).toEqual([]);
  });
  it("chapitre marquant: le mieux noté, sinon le plus annoté", () => {
    expect(defaultChapter(input)).toBe(4);
    expect(defaultChapter({ chapters: [ch(1, null, [note("a")]), ch(3, null, [note("b"), note("c")])], loose: [] })).toBe(3);
    expect(defaultChapter({ chapters: [], loose: [note("a")] })).toBeNull();
  });
});
