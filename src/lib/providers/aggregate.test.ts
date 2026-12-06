import { describe, expect, it } from "vitest";
import { mergeBooks } from "./aggregate";
import type { ProviderBook } from "./types";

const gb = (o: Partial<ProviderBook> = {}): ProviderBook => ({
  provider: "googlebooks",
  externalId: "g1",
  title: "Dune",
  authors: ["Frank Herbert"],
  ...o,
});
const ol = (o: Partial<ProviderBook> = {}): ProviderBook => ({
  provider: "openlibrary",
  externalId: "OL1W",
  title: "Dune",
  authors: ["Frank Herbert"],
  ...o,
});

describe("mergeBooks", () => {
  it("fusionne par ISBN et garde les notes de chaque source séparées", () => {
    const [b] = mergeBooks([
      [gb({ isbn13: "9780441013593", rating: 4.5, ratingsCount: 10 })],
      [ol({ isbn13: "9780441013593", rating: 4.2, ratingsCount: 99 })],
    ]);
    expect(b.id).toBe("isbn_9780441013593");
    expect(b.ratings.googlebooks?.rating).toBe(4.5);
    expect(b.ratings.openlibrary?.rating).toBe(4.2);
  });

  it("fusionne par titre + auteur quand les ISBN diffèrent (éditions différentes)", () => {
    const out = mergeBooks([[gb({ isbn13: "9780441013593" })], [ol({ isbn13: "9781473233966" })]]);
    expect(out).toHaveLength(1);
    expect(Object.keys(out[0].sources)).toHaveLength(2);
  });

  it("fusionne les genres: Google d'abord, puis Open Library, sans doublon", () => {
    const [b] = mergeBooks([
      [gb({ isbn13: "9780441013593", genres: ["Fiction", "Science fiction"] })],
      [ol({ isbn13: "9780441013593", genres: ["science fiction", "Space opera"] })],
    ]);
    expect(b.genres).toEqual(["Fiction", "Science fiction", "Space opera"]);
  });

  it("n'a pas de genres quand aucune source n'en fournit", () => {
    expect(mergeBooks([[gb()]])[0].genres).toBeUndefined();
  });

  it("ne fusionne pas deux livres différents", () => {
    const out = mergeBooks([[gb()], [ol({ title: "Dune Messiah" })]]);
    expect(out).toHaveLength(2);
  });

  it("applique la priorité: couverture et résumé Google avant Open Library", () => {
    const [b] = mergeBooks([
      [gb({ coverUrl: "g.jpg", description: "résumé google" })],
      [ol({ coverUrl: "o.jpg", description: "résumé ol" })],
    ]);
    expect(b.coverUrl).toBe("g.jpg");
    expect(b.description).toBe("résumé google");
  });

  it("complète les champs manquants avec l'autre source", () => {
    const [b] = mergeBooks([[gb()], [ol({ coverUrl: "o.jpg", pageCount: 612 })]]);
    expect(b.coverUrl).toBe("o.jpg");
    expect(b.pageCount).toBe(612);
  });

  it("fonctionne quand un fournisseur est en panne (liste vide)", () => {
    const out = mergeBooks([[], [ol()]]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("ol_OL1W");
  });
});
