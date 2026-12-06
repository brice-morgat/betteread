/** Genres d'un livre: découpe, filtrage et normalisation communs aux fournisseurs. */

export const MAX_GENRES_PER_SOURCE = 10;
export const MAX_GENRES = 12;
const MAX_LENGTH = 40;

/** Sujets techniques ou de catalogue, sans valeur pour le lecteur (comparés sans casse ni accent). */
const IGNORED = new Set([
  "general",
  "accessible book",
  "protected daisy",
  "in library",
  "overdrive",
  "internet archive wishlist",
  "large type books",
  "lending library",
  "open library staff picks",
  "reading level-grade 11",
  "reading level-grade 12",
  "fiction, general",
]);

const key = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Première lettre en majuscule; seulement si le texte est tout en minuscules (les sigles restent intacts). */
export function capitalizeGenre(s: string): string {
  return s === s.toLowerCase() ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Vrai pour un libellé lisible: pas de code (« nyt:… », chiffres, underscores), pas trop long. */
function isReadable(s: string): boolean {
  if (s.length < 2 || s.length > MAX_LENGTH) return false;
  if (/[:_=]|\d/.test(s)) return false;
  return /\p{L}/u.test(s);
}

/**
 * Nettoie une liste de genres: espaces, filtrage, dédoublonnage sans casse ni accent,
 * majuscule initiale. Choix simple: « Fiction » seul est conservé.
 */
export function cleanGenres(raw: readonly string[] | undefined, max = MAX_GENRES_PER_SOURCE): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw ?? []) {
    if (typeof item !== "string") continue;
    const s = item.replace(/\s+/g, " ").trim().replace(/[.,;]+$/, "");
    const k = key(s);
    if (!isReadable(s) || IGNORED.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(capitalizeGenre(s));
    if (out.length >= max) break;
  }
  return out;
}

/** Catégories Google Books (« Fiction / Romance / Historical »): chaque segment devient un genre. */
export function genresFromCategories(categories: readonly string[] | undefined): string[] {
  return cleanGenres((categories ?? []).flatMap((c) => c.split("/")));
}

/** Union dédoublonnée dans l'ordre des listes données (priorité à la première), plafonnée. */
export function mergeGenres(lists: readonly (readonly string[] | undefined)[], max = MAX_GENRES): string[] {
  return cleanGenres(
    lists.flatMap((l) => l ?? []),
    max,
  );
}
