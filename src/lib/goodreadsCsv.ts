import { fromGoodreadsText } from "./spoilers";
import { parseCsvObjects, toCsv } from "./csv";

/** Une ligne de l'export officiel Goodreads (goodreads_library_export.csv), nettoyée. */
export interface GoodreadsRow {
  goodreadsId: string;
  title: string;
  authors: string[];
  isbn13?: string;
  rating: number | null; // 0,25..5 (quarts d'étoile possibles), null si non noté
  averageRating?: number;
  /** Nombre de notes de l'œuvre sur Goodreads (toutes éditions). */
  ratingsCount?: number;
  dateStarted?: Date;
  /** Identifiant interne Goodreads du livre («kca://book/…»): indispensable pour écrire. */
  apiId?: string;
  description?: string;
  coverUrl?: string;
  language?: string;
  pageCount?: number;
  year?: number;
  dateRead?: Date;
  dateAdded?: Date;
  /** read | currently-reading | to-read (ou autre étagère exclusive: ignorée). */
  status: "read" | "reading" | "to-read" | null;
  customShelves: string[];
  review: string;
  privateNotes: string;
  /*
   * Ce que la source permet d'affirmer (synchro). Par défaut, une valeur absente veut dire «inconnue», jamais «retirée».
   */
  /** Champs que la page montre explicitement vides. */
  empty?: ("rating" | "dateStarted" | "dateRead")[];
  /** `customShelves` est la liste complète: une étagère absente a été retirée. */
  allShelves?: boolean;
}

const RESERVED_SHELVES = new Set(["read", "currently-reading", "to-read"]);

/** Goodreads écrit les ISBN sous la forme ="9780441013593" pour empêcher Excel de les altérer. */
export function cleanIsbn(raw: string | undefined): string | undefined {
  const digits = (raw ?? "").replace(/^=?"?|"?$/g, "").replace(/[^0-9Xx]/g, "");
  return /^97[89]\d{10}$/.test(digits) ? digits : undefined;
}

/** Les avis exportés contiennent du HTML léger (<br/>, <i>, entités). */
export function reviewToText(html: string): string {
  return fromGoodreadsText(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "2023/05/14" (ou 2023-05-14) → Date en UTC, sinon undefined. */
export function parseGrDate(s: string | undefined): Date | undefined {
  const m = (s ?? "").trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return undefined;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const int = (s: string | undefined) => {
  const n = parseInt(s ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function parseGoodreadsExport(csv: string): GoodreadsRow[] {
  const objs = parseCsvObjects(csv);
  if (objs.length === 0) return [];
  if (!("Title" in objs[0]) || !("Exclusive Shelf" in objs[0])) {
    throw new Error("Ce fichier ne ressemble pas à un export Goodreads (colonnes « Title » et « Exclusive Shelf » absentes).");
  }

  return objs
    .filter((o) => o["Title"]?.trim())
    .map((o) => {
      const shelf = (o["Exclusive Shelf"] ?? "").trim();
      const rating = parseInt(o["My Rating"] ?? "0", 10);
      const avg = parseFloat(o["Average Rating"] ?? "");
      const authors = [o["Author"], ...(o["Additional Authors"] ?? "").split(",")]
        .map((a) => a?.trim())
        .filter((a): a is string => !!a);
      return {
        goodreadsId: (o["Book Id"] ?? "").trim(),
        title: o["Title"].trim(),
        authors,
        isbn13: cleanIsbn(o["ISBN13"]),
        rating: rating >= 1 && rating <= 5 ? rating : null,
        averageRating: Number.isFinite(avg) && avg > 0 ? avg : undefined,
        pageCount: int(o["Number of Pages"]),
        year: int(o["Original Publication Year"]) ?? int(o["Year Published"]),
        dateRead: parseGrDate(o["Date Read"]),
        dateAdded: parseGrDate(o["Date Added"]),
        status: shelf === "read" ? "read" : shelf === "currently-reading" ? "reading" : shelf === "to-read" ? "to-read" : null,
        customShelves: (o["Bookshelves"] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s && !RESERVED_SHELVES.has(s)),
        review: reviewToText(o["My Review"] ?? ""),
        privateNotes: (o["Private Notes"] ?? "").trim(),
      } satisfies GoodreadsRow;
    });
}

/* ---------- Export vers Goodreads ---------- */

export interface ExportBook {
  title: string;
  authors: string[];
  isbn13?: string | null;
  pageCount?: number | null;
  year?: number | null;
  rating?: number | null;
  review?: string;
  status: "read" | "reading" | "to-read";
  dateRead?: Date | null;
  dateAdded?: Date | null;
  lists: string[];
}

/** Noms d'étagères Goodreads: minuscules, sans espaces ni accents. */
export function shelfSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const fmtDate = (d?: Date | null) =>
  d ? `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}` : "";

const HEADER = [
  "Book Id", "Title", "Author", "Author l-f", "Additional Authors", "ISBN", "ISBN13", "My Rating",
  "Average Rating", "Publisher", "Binding", "Number of Pages", "Year Published", "Original Publication Year",
  "Date Read", "Date Added", "Bookshelves", "Bookshelves with positions", "Exclusive Shelf", "My Review",
  "Spoiler", "Private Notes", "Read Count", "Owned Copies",
];

/** CSV au format de l'import Goodreads (goodreads.com/review/import). */
export function buildGoodreadsExport(books: ExportBook[]): string {
  const rows = books.map((b) => {
    const [first, ...others] = b.authors;
    const shelf = b.status === "reading" ? "currently-reading" : b.status;
    const shelves = [...new Set(b.lists.map(shelfSlug).filter(Boolean))].join(", ");
    return [
      "", b.title, first ?? "", "", others.join(", "), "", b.isbn13 ? `="${b.isbn13}"` : "",
      String(b.rating ?? 0), "", "", "", b.pageCount ? String(b.pageCount) : "", b.year ? String(b.year) : "",
      b.year ? String(b.year) : "", fmtDate(b.status === "read" ? b.dateRead : null), fmtDate(b.dateAdded),
      shelves, "", shelf, b.review ?? "", "", "", b.status === "read" ? "1" : "0", "0",
    ];
  });
  return toCsv([HEADER, ...rows]);
}
