import { describe, expect, it } from "vitest";
import { buildRecap, recapToText, type RecapNote } from "./chapterRecap";

const note = (chapter: number | null, content: string, createdAt: string, extra: Partial<RecapNote> = {}): RecapNote => ({
  content,
  page: null,
  isQuote: false,
  chapter,
  createdAt,
  ...extra,
});

describe("buildRecap", () => {
  it("aucune note avec chapitre: vide", () => {
    expect(buildRecap([], 10).isEmpty).toBe(true);
    expect(buildRecap([note(null, "libre", "2026-01-01")], 10)).toEqual({ sections: [], isEmpty: true });
  });

  it("ignore les notes sans chapitre", () => {
    const r = buildRecap([note(null, "libre", "2026-01-01"), note(2, "a", "2026-01-02")], 10);
    expect(r.sections.map((s) => s.chapter)).toEqual([2]);
    expect(r.isEmpty).toBe(false);
  });

  it("trie les chapitres numériquement (10 après 2) et les notes par date", () => {
    const r = buildRecap(
      [note(10, "dix", "2026-01-03"), note(2, "tard", "2026-01-05"), note(2, "tôt", "2026-01-01")],
      12,
    );
    expect(r.sections.map((s) => s.chapter)).toEqual([2, 10]);
    expect(r.sections[0].notes.map((x) => x.content)).toEqual(["tôt", "tard"]);
  });

  it("beyondTotal: vrai pour 14 avec N=12, jamais si N est inconnu", () => {
    const notes = [note(14, "loin", "2026-01-01"), note(3, "près", "2026-01-02")];
    expect(buildRecap(notes, 12).sections.map((s) => s.beyondTotal)).toEqual([false, true]);
    expect(buildRecap(notes, null).sections.every((s) => !s.beyondTotal)).toBe(true);
  });
});

describe("recapToText", () => {
  const recap = buildRecap(
    [
      note(3, "Une idée", "2026-01-01"),
      note(3, "Belle phrase", "2026-01-02", { isQuote: true, page: 120 }),
      note(14, "Trop loin", "2026-01-03"),
    ],
    12,
  );

  it("texte stable: citation entre « », page, ligne au-delà de N, pas de date", () => {
    expect(recapToText(recap, "Dune", 12)).toBe(
      [
        "Récap de mes chapitres: Dune",
        "",
        "Chapitre 3",
        "- Une idée",
        "- « Belle phrase » (p. 120)",
        "",
        "Chapitre 14 (au-delà de 12)",
        "- Trop loin",
      ].join("\n"),
    );
  });

  it("aucune section vide", () => {
    expect(recapToText(buildRecap([], 5), "Dune")).toBe("Récap de mes chapitres: Dune");
  });
});

describe("titres de chapitre dans le récap", () => {
  const notes = [note(1, "a", "2026-01-01"), note(2, "b", "2026-01-02"), note(5, "c", "2026-01-03")];
  const titles = ["Prologue", "", "", "", ""];
  it("section = titre personnalisé, sinon «Chapitre n»", () => {
    expect(buildRecap(notes, 5, titles).sections.map((s) => s.label)).toEqual(["Prologue", "Chapitre 2", "Chapitre 5"]);
    expect(buildRecap(notes, 5).sections.map((s) => s.label)).toEqual(["Chapitre 1", "Chapitre 2", "Chapitre 5"]);
  });
  it("recapToText utilise le titre", () => {
    expect(recapToText(buildRecap(notes, 4, titles), "Dune", 4)).toBe(
      ["Récap de mes chapitres: Dune", "", "Prologue", "- a", "", "Chapitre 2", "- b", "", "Chapitre 5 (au-delà de 4)", "- c"].join("\n"),
    );
  });
});
