/**
 * Extraction des pages Goodreads reçues du navigateur de l'utilisateur.
 * - Fiche livre: Goodreads embarque son état applicatif (JSON) dans la page: bien plus stable que le HTML.
 * - Étagère («Mes livres»): tableau HTML classique, une ligne par livre.
 * Toutes les fonctions sont pures (HTML en entrée, données en sortie) et testables sans réseau.
 */
import { parse } from "node-html-parser";
import { cleanIsbn, reviewToText, type GoodreadsRow } from "./goodreadsCsv";

export type GrStatus = "read" | "reading" | "to-read";

const SHELF_STATUS: Record<string, GrStatus> = { read: "read", "currently-reading": "reading", "to-read": "to-read" };

export interface GoodreadsReview {
  author: string;
  rating: number | null;
  text: string;
  likes: number;
  date?: string;
}

export interface GoodreadsBookPage {
  goodreadsId: string; // identifiant de l'édition affichée
  /** Identifiant interne («kca://book/…»), requis par l'API d'écriture de Goodreads. */
  kcaId?: string;
  workId?: string; // identifiant de l'œuvre: la note est commune à toutes les éditions
  title: string;
  authors: string[];
  isbn13?: string;
  language?: string;
  pageCount?: number;
  publisher?: string;
  year?: number;
  description?: string;
  coverUrl?: string;
  genres: string[];
  series?: { title: string; position?: string };
  /** Statistiques de l'œuvre (toutes éditions et langues confondues). */
  stats: {
    averageRating?: number;
    ratingsCount?: number;
    distribution?: number[]; // [1★ … 5★]
    textReviewsCount?: number;
    frenchReviewsCount?: number;
  };
  /** Ce que l'utilisateur a déjà fait sur ce livre, si la page est ouverte connecté. */
  viewer: { status: GrStatus | null; rating: number | null; review: string; shelfName?: string };
  reviews: GoodreadsReview[];
}

/* ---------- utilitaires ---------- */

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** "Oct 30, 2026" ou "October 30, 2026" → Date UTC. */
export function parseLongDate(s: string | undefined): Date | undefined {
  const m = (s ?? "").trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})$/);
  if (!m) return undefined;
  const month = MONTHS[m[1].toLowerCase()];
  return month === undefined ? undefined : new Date(Date.UTC(+m[3], month, +m[2]));
}

/** "Shusterman, Neal" → "Neal Shusterman". */
export function flipName(s: string): string {
  const m = s.trim().match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2].trim()} ${m[1].trim()}` : s.trim();
}

const num = (s: string | undefined): number | undefined => {
  const n = parseFloat((s ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/* ---------- fiche livre ---------- */

function readNextData(html: string): Json {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Données de la page introuvables (page Goodreads non reconnue).");
  try {
    return JSON.parse(m[1]) as Json;
  } catch {
    throw new Error("Données de la page illisibles.");
  }
}

export function parseBookPage(html: string): GoodreadsBookPage {
  const data = readNextData(html);
  const props = data.props as Json | undefined;
  const ap = (props?.pageProps as Json | undefined)?.apolloState as Record<string, Json> | undefined;
  if (!ap) throw new Error("État applicatif Goodreads introuvable.");

  /** Suit une référence Apollo ({__ref}) ou renvoie l'objet tel quel. */
  const deref = (v: unknown): Json | undefined => {
    if (!isObj(v)) return undefined;
    const ref = v.__ref;
    return typeof ref === "string" ? ap[ref] : v;
  };

  const root = ap.ROOT_QUERY;
  const bookKey = Object.keys(root ?? {}).find((k) => k.startsWith("getBookByLegacyId"));
  const book = bookKey ? deref(root[bookKey]) : undefined;
  if (!book) throw new Error("Livre introuvable dans la page.");

  const details = (book.details as Json | undefined) ?? {};
  const work = deref(book.work);
  const stats = (work?.stats as Json | undefined) ?? {};
  const workDetails = (work?.details as Json | undefined) ?? {};

  const authors: string[] = [];
  const primary = deref((book.primaryContributorEdge as Json | undefined)?.node);
  if (typeof primary?.name === "string") authors.push(primary.name);
  for (const e of (book.secondaryContributorEdges as Json[] | undefined) ?? []) {
    const node = deref(e.node);
    if (e.role === "Author" && typeof node?.name === "string" && !authors.includes(node.name)) authors.push(node.name);
  }

  const ms = (workDetails.publicationTime ?? details.publicationTime) as number | undefined;
  const dist = stats.ratingsCountDist;
  const frCount = ((stats.textReviewsLanguageCounts as Json[] | undefined) ?? []).find((x) => x.isoLanguageCode === "fr");

  const seriesEdge = ((book.bookSeries as Json[] | undefined) ?? [])[0];
  const series = seriesEdge ? deref(seriesEdge.series) : undefined;

  const descriptionKey = Object.keys(book).find((k) => k.startsWith("description") && k.includes("stripped"));
  const rawDescription = (descriptionKey ? book[descriptionKey] : book.description) as string | undefined;

  // Statut et avis de l'utilisateur connecté.
  const shelving = deref(book.viewerShelving);
  const shelfName = (shelving?.shelf as Json | undefined)?.name as string | undefined;
  const myReview = deref(shelving?.review);
  const precise = myReview?.preciseRating ?? myReview?.rating;

  // Avis des autres lecteurs.
  const reviews: GoodreadsReview[] = [];
  for (const edge of ((root.getReviews as Json | undefined)?.edges as Json[] | undefined) ?? []) {
    const r = deref(edge.node);
    if (!r || typeof r.text !== "string" || !r.text.trim()) continue;
    const creator = deref(r.creator);
    reviews.push({
      author: typeof creator?.name === "string" ? creator.name : "Lecteur Goodreads",
      rating: typeof r.rating === "number" && r.rating > 0 ? r.rating : null,
      text: reviewToText(r.text),
      likes: typeof r.likeCount === "number" ? r.likeCount : 0,
      date: typeof r.createdAt === "number" ? new Date(r.createdAt).toISOString() : undefined,
    });
  }

  return {
    goodreadsId: String(book.legacyId ?? ""),
    kcaId: typeof book.id === "string" && book.id.startsWith("kca://book/") ? book.id : undefined,
    workId: work?.legacyId !== undefined ? String(work.legacyId) : undefined,
    title: String(book.title ?? book.titleComplete ?? ""),
    authors,
    isbn13: cleanIsbn(details.isbn13 as string | undefined),
    language: (details.language as Json | undefined)?.name as string | undefined,
    pageCount: typeof details.numPages === "number" ? details.numPages : undefined,
    publisher: typeof details.publisher === "string" ? details.publisher : undefined,
    year: typeof ms === "number" ? new Date(ms).getUTCFullYear() : undefined,
    description: rawDescription ? reviewToText(rawDescription.replace(/\r\n/g, "\n")) : undefined,
    coverUrl: typeof book.imageUrl === "string" ? book.imageUrl : undefined,
    genres: ((book.bookGenres as Json[] | undefined) ?? [])
      .map((g) => (deref(g.genre)?.name ?? (g.genre as Json | undefined)?.name) as string | undefined)
      .filter((n): n is string => !!n),
    series: series && typeof series.title === "string"
      ? { title: series.title, position: typeof seriesEdge.userPosition === "string" ? seriesEdge.userPosition : undefined }
      : undefined,
    stats: {
      averageRating: typeof stats.averageRating === "number" ? stats.averageRating : undefined,
      ratingsCount: typeof stats.ratingsCount === "number" ? stats.ratingsCount : undefined,
      distribution: Array.isArray(dist) && dist.every((n) => typeof n === "number") ? (dist as number[]) : undefined,
      textReviewsCount: typeof stats.textReviewsCount === "number" ? stats.textReviewsCount : undefined,
      frenchReviewsCount: typeof frCount?.count === "number" ? frCount.count : undefined,
    },
    viewer: {
      status: shelfName ? (SHELF_STATUS[shelfName] ?? null) : null,
      rating: typeof precise === "number" && precise > 0 ? precise : null,
      review: typeof myReview?.text === "string" ? reviewToText(myReview.text) : "",
      shelfName,
    },
    reviews,
  };
}

/** Convertit une fiche en ligne d'import (même chemin que le CSV: idempotent, sans écrasement). */
export function bookPageToRow(p: GoodreadsBookPage): GoodreadsRow {
  return {
    goodreadsId: p.goodreadsId,
    apiId: p.kcaId,
    title: p.title,
    authors: p.authors,
    isbn13: p.isbn13,
    rating: p.viewer.rating,
    averageRating: p.stats.averageRating,
    ratingsCount: p.stats.ratingsCount,
    pageCount: p.pageCount,
    year: p.year,
    status: p.viewer.status,
    customShelves: [],
    review: p.viewer.review,
    privateNotes: "",
    description: p.description,
    coverUrl: p.coverUrl,
    language: p.language,
  };
}

/* ---------- étagère ---------- */

export interface ShelfPage {
  rows: GoodreadsRow[];
  /** Nombre total annoncé dans le titre («(3 books)»): permet de savoir s'il reste des pages. */
  totalBooks?: number;
}

export function parseShelfPage(html: string): ShelfPage {
  const doc = parse(html);
  const table = doc.querySelector("table#books");
  if (!table) throw new Error("Tableau de livres introuvable (page Goodreads non reconnue).");

  const rows: GoodreadsRow[] = [];
  for (const tr of table.querySelectorAll("tr.bookalike")) {
    const text = (sel: string) => tr.querySelector(sel)?.text.replace(/\s+/g, " ").trim() ?? "";

    const link = tr.querySelector("td.field.title a");
    const href = link?.getAttribute("href") ?? "";
    const goodreadsId = href.match(/\/book\/show\/(\d+)/)?.[1] ?? tr.querySelector("[data-resource-id]")?.getAttribute("data-resource-id") ?? "";
    // Le titre sans la série: «La Faucheuse», pas «La Faucheuse (La Faucheuse, #1)».
    link?.querySelectorAll("span").forEach((s) => s.remove());
    const title = link?.text.replace(/\s+/g, " ").trim() ?? "";
    if (!title) continue;

    const stars = tr.querySelector("td.field.rating .stars");
    const myRating = parseFloat(stars?.getAttribute("data-rating") ?? "0");

    const shelves = tr.querySelectorAll("td.field.shelves a.shelfLink").map((a) => a.text.trim());
    const statusShelf = shelves.find((s) => s in SHELF_STATUS);

    // «Vide» seulement si la page le dit: une cellule absente ou une date illisible reste «inconnue».
    const empty: NonNullable<GoodreadsRow["empty"]> = [];
    if (stars?.getAttribute("data-rating") === "0") empty.push("rating");
    const notSet = (field: string) =>
      !tr.querySelector(`td.field.${field} .${field}_value`) && /\bnot set\b/.test(text(`td.field.${field}`));
    if (notSet("date_started")) empty.push("dateStarted");
    if (notSet("date_read")) empty.push("dateRead");

    rows.push({
      goodreadsId,
      title,
      authors: tr.querySelectorAll("td.field.author .value a").map((a) => flipName(a.text)).filter(Boolean),
      isbn13: cleanIsbn(text("td.field.isbn13 .value")),
      rating: Number.isFinite(myRating) && myRating > 0 ? myRating : null,
      averageRating: num(text("td.field.avg_rating .value")),
      ratingsCount: num(text("td.field.num_ratings .value")),
      pageCount: num(text("td.field.num_pages .value nobr")),
      year: Number(text("td.field.date_pub .value").match(/\d{4}/)?.[0]) || undefined,
      dateRead: parseLongDate(text("td.field.date_read .date_read_value")),
      dateStarted: parseLongDate(text("td.field.date_started .date_started_value")),
      dateAdded: parseLongDate(tr.querySelector("td.field.date_added span[title]")?.getAttribute("title") ?? undefined),
      status: statusShelf ? SHELF_STATUS[statusShelf] : null,
      customShelves: shelves.filter((s) => !(s in SHELF_STATUS)),
      // Le texte de l'avis n'est lu que depuis la fiche du livre (structure fiable); ici seule la note l'est.
      review: "",
      privateNotes: "",
      empty,
      // Tout livre est au moins sur une étagère: aucune étagère affichée = colonne non lue.
      allShelves: shelves.length > 0,
    });
  }

  const total = doc.querySelector("title")?.text.match(/\((\d[\d,]*)\s+books?\)/)?.[1];
  return { rows, totalBooks: total ? Number(total.replace(/,/g, "")) : undefined };
}
