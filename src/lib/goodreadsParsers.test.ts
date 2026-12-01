import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { bookPageToRow, flipName, parseBookPage, parseLongDate, parseShelfPage } from "./goodreadsParsers";

/* ---------- fixtures synthétiques (même structure que les vraies pages, données inventées) ---------- */

function bookHtml(opts: { shelf?: string; precise?: number; reviewText?: string | null } = {}): string {
  const ap: Record<string, unknown> = {
    ROOT_QUERY: {
      'getBookByLegacyId({"legacyId":"111"})': { __ref: "Book:b1" },
      getReviews: { edges: [{ node: { __ref: "Review:r1" } }, { node: { __ref: "Review:r2" } }] },
    },
    "Book:b1": {
      id: "kca://book/amzn1.gr.book.v3.TEST",
      legacyId: 111,
      title: "Le Livre Test",
      titleComplete: "Le Livre Test (Série, #1)",
      description: "Résumé <b>HTML</b>",
      'description({"stripped":true})': "Un résumé\r\nsur deux lignes",
      imageUrl: "https://img.example/cover.jpg",
      primaryContributorEdge: { node: { __ref: "Contributor:c1" }, role: "Author" },
      secondaryContributorEdges: [
        { node: { __ref: "Contributor:c2" }, role: "Translator" },
        { node: { __ref: "Contributor:c3" }, role: "Author" },
      ],
      details: { numPages: 495, isbn13: "9782221198674", publicationTime: 1487232000000, publisher: "Éd. Test", language: { name: "French" } },
      bookGenres: [{ genre: { name: "Fantasy" } }, { genre: { name: "Jeunesse" } }],
      bookSeries: [{ userPosition: "1", series: { __ref: "Series:s1" } }],
      work: { __ref: "Work:w1" },
      ...(opts.shelf ? { viewerShelving: { __ref: "Shelving:sh1" } } : {}),
    },
    "Contributor:c1": { name: "Neal Auteur" },
    "Contributor:c2": { name: "Traducteur Ignoré" },
    "Contributor:c3": { name: "Co Auteur" },
    "Series:s1": { title: "La Série" },
    "Work:w1": {
      legacyId: 999,
      details: { publicationTime: 1000000000000 },
      stats: {
        averageRating: 4.31,
        ratingsCount: 453646,
        ratingsCountDist: [3110, 10211, 50327, 168670, 221328],
        textReviewsCount: 62785,
        textReviewsLanguageCounts: [{ isoLanguageCode: "en", count: 5 }, { isoLanguageCode: "fr", count: 699 }],
      },
    },
    "Shelving:sh1": { shelf: { name: opts.shelf }, review: { __ref: "Review:mine" } },
    "Review:mine": {
      rating: Math.round(opts.precise ?? 0),
      preciseRating: opts.precise ?? null,
      text: opts.reviewText ?? null,
    },
    "Review:r1": { creator: { __ref: "User:u1" }, text: "Excellent<br/>livre", rating: 5, likeCount: 12, createdAt: 1700000000000 },
    "Review:r2": { creator: { __ref: "User:u2" }, text: null, rating: 3, likeCount: 0 }, // sans texte: ignoré
    "User:u1": { name: "Lectrice" },
    "User:u2": { name: "Muet" },
  };
  const next = JSON.stringify({ props: { pageProps: { apolloState: ap, jwtToken: "REDACTED" } } });
  return `<html><head><script id="__NEXT_DATA__" type="application/json">${next}</script></head><body></body></html>`;
}

function shelfRow(o: { id: number; bookId: number; title: string; series?: string; author: string; isbn13: string; rating: number; shelves: string[]; read?: string; started?: string }) {
  const shelfLinks = o.shelves.map((s) => `<a class="shelfLink" href="/review/list/1?shelf=${s}">${s}</a>`).join(", ");
  return `<tr id="review_${o.id}" class="bookalike review">
  <td class="field cover"><div class="value"><div data-resource-type="Book" data-resource-id="${o.bookId}"><a href="/book/show/${o.bookId}-x"><img alt="x" src="https://img/x._SY75_.jpg"></a></div></div></td>
  <td class="field title"><div class="value"><a title="${o.title}" href="/book/show/${o.bookId}-x">
      ${o.title}
        ${o.series ? `<span class="darkGreyText">(${o.series})</span>` : ""}
</a></div></td>
  <td class="field author"><div class="value"><a href="/author/show/1.X">${o.author}</a><span title="Goodreads Author!">*</span></div></td>
  <td class="field isbn13" style="display: none"><div class="value">    ${o.isbn13}
</div></td>
  <td class="field num_pages" style="display: none"><div class="value"><nobr>
        495
        <span class="greyText">pp</span></nobr></div></td>
  <td class="field avg_rating"><div class="value">    4.31
</div></td>
  <td class="field num_ratings" style="display: none"><div class="value">    453,645
</div></td>
  <td class="field date_pub" style="display: none"><div class="value">      Nov 22, 2016
</div></td>
  <td class="field rating"><div class="value"><div class="stars" data-rating="${o.rating}"></div></div></td>
  <td class="field shelves"><div class="value"><span>${shelfLinks}</span><br><a class="shelfChooserLink">[edit]</a></div></td>
  <td class="field date_started" style="display: none"><div class="value">${o.started ? `<span class="date_started_value">${o.started}</span>` : `<span class="greyText">not set</span>`}</div></td>
  <td class="field date_read"><div class="value">${o.read ? `<span class="date_read_value">${o.read}</span>` : `<span class="greyText">not set</span>`}</div></td>
  <td class="field date_added"><div class="value"><span title="October 30, 2026">Oct 30, 2026</span></div></td>
</tr>`;
}

const shelfHtml = (rows: string[], title = "Test’s 'read' books on Goodreads (2 books)") =>
  `<html><head><title>${title}</title></head><body><table id="books"><thead><tr id="booksHeader"><th>x</th></tr></thead><tbody id="booksBody">${rows.join("\n")}</tbody></table></body></html>`;

/* ---------- utilitaires ---------- */

describe("utilitaires", () => {
  it("lit les dates longues anglaises", () => {
    expect(parseLongDate("Oct 30, 2026")?.toISOString()).toBe("2026-10-30T00:00:00.000Z");
    expect(parseLongDate("October 30, 2026")?.toISOString()).toBe("2026-10-30T00:00:00.000Z");
    expect(parseLongDate("not set")).toBeUndefined();
    expect(parseLongDate(undefined)).toBeUndefined();
  });

  it("remet les noms dans l'ordre Prénom Nom", () => {
    expect(flipName("Shusterman, Neal")).toBe("Neal Shusterman");
    expect(flipName("Homère")).toBe("Homère");
  });
});

/* ---------- fiche livre ---------- */

describe("parseBookPage", () => {
  it("extrait le livre, l'œuvre et les statistiques mondiales", () => {
    const p = parseBookPage(bookHtml());
    expect(p).toMatchObject({
      goodreadsId: "111",
      kcaId: "kca://book/amzn1.gr.book.v3.TEST",
      workId: "999",
      title: "Le Livre Test",
      isbn13: "9782221198674",
      language: "French",
      pageCount: 495,
      publisher: "Éd. Test",
      year: 2001, // année de l'œuvre originale (1000000000000 ms), pas de l'édition
      genres: ["Fantasy", "Jeunesse"],
      series: { title: "La Série", position: "1" },
    });
    expect(p.stats).toEqual({
      averageRating: 4.31,
      ratingsCount: 453646,
      distribution: [3110, 10211, 50327, 168670, 221328],
      textReviewsCount: 62785,
      frenchReviewsCount: 699,
    });
  });

  it("garde les auteurs et écarte les traducteurs", () => {
    expect(parseBookPage(bookHtml()).authors).toEqual(["Neal Auteur", "Co Auteur"]);
  });

  it("donne le résumé en texte brut, sans HTML ni retours Windows", () => {
    expect(parseBookPage(bookHtml()).description).toBe("Un résumé\nsur deux lignes");
  });

  it("ne garde que les avis avec texte, nettoyés", () => {
    const { reviews } = parseBookPage(bookHtml());
    expect(reviews).toEqual([
      { author: "Lectrice", rating: 5, text: "Excellent\nlivre", likes: 12, date: new Date(1700000000000).toISOString() },
    ]);
  });

  it("sans statut: viewer vide", () => {
    expect(parseBookPage(bookHtml()).viewer).toEqual({ status: null, rating: null, review: "", shelfName: undefined });
  });

  it("lit l'étagère et la note précise (4,75) de l'utilisateur, sans l'arrondir", () => {
    const v = parseBookPage(bookHtml({ shelf: "read", precise: 4.75, reviewText: "Mon <i>avis</i>" })).viewer;
    expect(v).toMatchObject({ status: "read", rating: 4.75, review: "Mon avis" });
  });

  it.each([
    ["currently-reading", "reading"],
    ["to-read", "to-read"],
    ["read", "read"],
    ["favoris", null], // étagère personnalisée: pas un statut
  ])("étagère %s → statut %s", (shelf, status) => {
    expect(parseBookPage(bookHtml({ shelf })).viewer.status).toBe(status);
  });

  it("se convertit en ligne d'import avec la note de l'œuvre", () => {
    const row = bookPageToRow(parseBookPage(bookHtml({ shelf: "read", precise: 4.75 })));
    expect(row).toMatchObject({
      goodreadsId: "111",
      apiId: "kca://book/amzn1.gr.book.v3.TEST",
      isbn13: "9782221198674",
      status: "read",
      rating: 4.75,
      averageRating: 4.31,
      ratingsCount: 453646,
      description: "Un résumé\nsur deux lignes",
    });
  });

  it("refuse une page qui n'est pas une fiche Goodreads", () => {
    expect(() => parseBookPage("<html><body>rien</body></html>")).toThrow(/introuvables/);
    expect(() => parseBookPage('<script id="__NEXT_DATA__">{"props":{}}</script>')).toThrow(/introuvable/);
  });
});

/* ---------- étagère ---------- */

describe("parseShelfPage", () => {
  const html = shelfHtml([
    shelfRow({ id: 1, bookId: 34234258, title: "La Faucheuse", series: "La Faucheuse, #1", author: "Shusterman, Neal", isbn13: "9782221198674", rating: 4.75, shelves: ["read", "favoris"], read: "Oct 31, 2026", started: "Oct 1, 2026" }),
    shelfRow({ id: 2, bookId: 247530526, title: "La Révolte de la reine", author: "Moncomble, Morgane", isbn13: "9791042905842", rating: 0, shelves: ["currently-reading"], started: "Oct 30, 2026" }),
  ]);
  const { rows, totalBooks } = parseShelfPage(html);

  it("lit toutes les lignes et le total annoncé", () => {
    expect(rows).toHaveLength(2);
    expect(totalBooks).toBe(2);
  });

  it("extrait un livre lu et noté", () => {
    expect(rows[0]).toMatchObject({
      goodreadsId: "34234258",
      title: "La Faucheuse", // sans la série
      authors: ["Neal Shusterman"],
      isbn13: "9782221198674",
      pageCount: 495,
      averageRating: 4.31,
      ratingsCount: 453645,
      year: 2016,
      rating: 4.75,
      status: "read",
      customShelves: ["favoris"],
    });
    expect(rows[0].dateRead?.toISOString()).toBe("2026-10-31T00:00:00.000Z");
    expect(rows[0].dateStarted?.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(rows[0].dateAdded?.toISOString()).toBe("2026-10-30T00:00:00.000Z");
  });

  it("déduit le statut de la colonne étagères, pas de l'adresse; non noté → null", () => {
    expect(rows[1]).toMatchObject({ status: "reading", rating: null, customShelves: [] });
    expect(rows[1].dateRead).toBeUndefined();
  });

  it("annonce un total supérieur au nombre de lignes quand il reste des pages", () => {
    const partial = shelfHtml([shelfRow({ id: 1, bookId: 1, title: "A", author: "B, C", isbn13: "9782221198674", rating: 0, shelves: ["to-read"] })], "X 'read' books on Goodreads (87 books)");
    expect(parseShelfPage(partial).totalBooks).toBe(87);
    expect(parseShelfPage(partial).rows).toHaveLength(1);
  });

  it("refuse une page sans tableau de livres", () => {
    expect(() => parseShelfPage("<html><body>rien</body></html>")).toThrow(/introuvable/);
  });
});

/* ---------- vraies pages capturées (si présentes en local; ignorées sinon, ex. en CI) ---------- */

const dir = path.resolve(process.cwd(), ".captures");
const real = (prefix: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith(".html")) : [];

describe.skipIf(real("book-").length === 0)("vraies fiches capturées", () => {
  it.each(real("book-"))("%s est lisible et complète", (f) => {
    const p = parseBookPage(fs.readFileSync(path.join(dir, f), "utf8"));
    expect(p.goodreadsId).toMatch(/^\d+$/);
    expect(p.title.length).toBeGreaterThan(0);
    expect(p.authors.length).toBeGreaterThan(0);
    expect(p.isbn13).toMatch(/^97[89]\d{10}$/);
    expect(p.stats.averageRating).toBeGreaterThan(0);
    expect(p.stats.averageRating).toBeLessThanOrEqual(5);
    expect(p.stats.distribution).toHaveLength(5);
    expect(p.description?.length ?? 0).toBeGreaterThan(20);
    expect(p.reviews.length).toBeGreaterThan(0);
  });
});

describe.skipIf(real("shelf-").length === 0)("vraies étagères capturées", () => {
  it.each(real("shelf-"))("%s est lisible", (f) => {
    const { rows, totalBooks } = parseShelfPage(fs.readFileSync(path.join(dir, f), "utf8"));
    // Une étagère vide («0 books») est valide: zéro ligne, sans erreur.
    if (totalBooks === 0) expect(rows).toHaveLength(0);
    else expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.goodreadsId).toMatch(/^\d+$/);
      expect(r.title.length).toBeGreaterThan(0);
      expect(r.authors.length).toBeGreaterThan(0);
      expect(r.isbn13).toMatch(/^97[89]\d{10}$/);
      expect(r.status).not.toBeNull();
    }
  });
});
