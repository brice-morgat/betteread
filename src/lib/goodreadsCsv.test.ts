import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";
import {
  buildGoodreadsExport,
  cleanIsbn,
  parseGoodreadsExport,
  parseGrDate,
  reviewToText,
  shelfSlug,
} from "./goodreadsCsv";

const HEADER =
  "Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies";

// Reproduit le format réel: ISBN en ="…", avis HTML sur plusieurs lignes, guillemets doublés.
const SAMPLE = [
  HEADER,
  `234225,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank",,="0441013597",="9780441013593",5,4.28,Ace,Paperback,604,2005,1965,2023/05/14,2023/01/02,"sci-fi, favoris","sci-fi (#1)",read,"Un chef-d'œuvre.<br/><br/>Le passage « Fear is the mind-killer » m'a marqué &amp; ""hanté"".",,"note privée",1,0`,
  `5907,Le Hobbit,J.R.R. Tolkien,"Tolkien, J.R.R.","Alan Lee, Christopher Tolkien",="",="",0,4.28,,,310,1937,1937,,2024/02/10,,"",currently-reading,,,,0,0`,
  `99,Livre sans ISBN,Auteur Inconnu,,,="",="",0,3.5,,,,,,,2024/03/01,to-read,"to-read (#4)",to-read,,,,0,0`,
].join("\r\n");

describe("parseCsv", () => {
  it("gère guillemets, virgules et retours à la ligne dans un champ", () => {
    const rows = parseCsv('a,"b,c","d\ne ""f"""\n1,2,3');
    expect(rows).toEqual([["a", "b,c", 'd\ne "f"'], ["1", "2", "3"]]);
  });

  it("ignore le BOM et les lignes vides", () => {
    expect(parseCsv("﻿a,b\r\n\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("toCsv puis parseCsv redonnent les mêmes données", () => {
    const data = [["x", 'a "citation", ok'], ["ligne\nsuivante", ""]];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });
});

describe("helpers Goodreads", () => {
  it("nettoie l'ISBN au format Excel", () => {
    expect(cleanIsbn('="9780441013593"')).toBe("9780441013593");
    expect(cleanIsbn("9780441013593")).toBe("9780441013593");
    expect(cleanIsbn('="0441013597"')).toBeUndefined(); // ISBN-10: non utilisé
    expect(cleanIsbn('=""')).toBeUndefined();
  });

  it("convertit l'avis HTML en texte", () => {
    expect(reviewToText("Bien<br/><br/>Vraiment &amp; <i>très</i> bien")).toBe("Bien\n\nVraiment & très bien");
  });

  it("lit les dates Goodreads", () => {
    expect(parseGrDate("2023/05/14")?.toISOString()).toBe("2023-05-14T00:00:00.000Z");
    expect(parseGrDate("")).toBeUndefined();
    expect(parseGrDate("n'importe quoi")).toBeUndefined();
  });

  it("normalise les noms d'étagères", () => {
    expect(shelfSlug("Vacances d'été")).toBe("vacances-d-ete");
  });
});

describe("parseGoodreadsExport", () => {
  const rows = parseGoodreadsExport(SAMPLE);

  it("lit les 3 livres", () => expect(rows).toHaveLength(3));

  it("extrait un livre lu complet", () => {
    const dune = rows[0];
    expect(dune).toMatchObject({
      goodreadsId: "234225",
      title: "Dune (Dune, #1)",
      authors: ["Frank Herbert"],
      isbn13: "9780441013593",
      rating: 5,
      averageRating: 4.28,
      pageCount: 604,
      year: 1965, // année de première publication d'abord
      status: "read",
      customShelves: ["sci-fi", "favoris"],
      privateNotes: "note privée",
    });
    expect(dune.dateRead?.toISOString()).toBe("2023-05-14T00:00:00.000Z");
    expect(dune.review).toContain("Un chef-d'œuvre.\n\nLe passage « Fear is the mind-killer »");
    expect(dune.review).toContain('& "hanté"');
  });

  it("gère un livre en cours, sans ISBN, avec co-auteurs", () => {
    expect(rows[1]).toMatchObject({
      status: "reading",
      rating: null,
      isbn13: undefined,
      authors: ["J.R.R. Tolkien", "Alan Lee", "Christopher Tolkien"],
    });
  });

  it("ne compte pas l'étagère to-read comme liste personnalisée", () => {
    expect(rows[2].status).toBe("to-read");
    expect(rows[2].customShelves).toEqual([]);
  });

  it("refuse un fichier qui n'est pas un export Goodreads", () => {
    expect(() => parseGoodreadsExport("nom,prix\nA,3")).toThrow(/export Goodreads/);
  });

  it("renvoie une liste vide pour un fichier vide", () => {
    expect(parseGoodreadsExport("")).toEqual([]);
  });
});

describe("buildGoodreadsExport", () => {
  const csv = buildGoodreadsExport([
    {
      title: "Dune",
      authors: ["Frank Herbert"],
      isbn13: "9780441013593",
      pageCount: 604,
      year: 1965,
      rating: 5,
      review: 'Génial, "vraiment"\nà relire',
      status: "read",
      dateRead: new Date(Date.UTC(2023, 4, 14)),
      lists: ["Science Fiction", "À offrir"],
    },
    { title: "Le Hobbit", authors: ["Tolkien", "Lee"], status: "reading", lists: [] },
  ]);

  it("est relisible par notre propre parseur (aller-retour)", () => {
    const back = parseGoodreadsExport(csv);
    expect(back).toHaveLength(2);
    expect(back[0]).toMatchObject({
      title: "Dune",
      isbn13: "9780441013593",
      rating: 5,
      status: "read",
      customShelves: ["science-fiction", "a-offrir"],
    });
    expect(back[0].review).toBe('Génial, "vraiment"\nà relire');
    expect(back[0].dateRead?.toISOString()).toBe("2023-05-14T00:00:00.000Z");
    expect(back[1]).toMatchObject({ status: "reading", authors: ["Tolkien", "Lee"], rating: null });
  });

  it("écrit l'ISBN sous forme =\"…\" (CSV standard: guillemets doublés)", () => {
    expect(csv).toContain('"=""9780441013593"""');
  });
});
