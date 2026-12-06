/**
 * Page d'édition d'un avis chez Goodreads (/review/edit/{id}): une application Next.js dont l'état est dans la page
 * (`self.__next_f.push`) et dont la sauvegarde est une «Server Action» à l'identifiant propre à chaque version du site.
 * Fonctions pures, portées de ShelfSync (Lyfts, MIT) — shelfsync/lib/goodreads/api.lua.
 */
import { reviewToText } from "./goodreadsCsv";

/** Fin du JSON (objet, tableau) qui commence en `start`, en respectant les chaînes. */
export function balancedEnd(text: string, start: number): number | null {
  const stack: string[] = [];
  let quoted = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return null;
      if (stack.length === 0) return i;
    }
  }
  return null;
}

/** Le texte que Goodreads envoie en plusieurs morceaux dans la page, remis bout à bout. */
export function parseFlight(html: string): string | null {
  const rows: string[] = [];
  for (const script of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script\s*>/g)) {
    const code = script[1];
    let from = 0;
    for (;;) {
      const push = code.indexOf("self.__next_f.push", from);
      if (push < 0) break;
      const open = code.indexOf("[", push);
      const close = open < 0 ? null : balancedEnd(code, open);
      if (close === null) break;
      try {
        const payload = JSON.parse(code.slice(open, close + 1));
        if (Array.isArray(payload) && payload[0] === 1 && typeof payload[1] === "string") rows.push(payload[1]);
      } catch {
        /* morceau illisible: ignoré */
      }
      from = close + 1;
    }
  }
  return rows.length ? rows.join("\n") : null;
}

type Kind = "string" | "boolean" | "array";

/** Première valeur du type voulu pour la clé `name` (les clés nulles ou d'un autre type sont sautées). */
export function extractProperty(text: string, name: string, kind: Kind): unknown {
  const needle = `"${name}":`;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at < 0) return undefined;
    let start = at + needle.length;
    while (/\s/.test(text[start] ?? "")) start++;
    const first = text[start];
    let end: number | null = null;
    if (first === '"') {
      for (let i = start + 1, escaped = false; i < text.length; i++) {
        if (escaped) escaped = false;
        else if (text[i] === "\\") escaped = true;
        else if (text[i] === '"') {
          end = i;
          break;
        }
      }
    } else if (first === "[" || first === "{") end = balancedEnd(text, start);
    else {
      end = start;
      while (end < text.length && !/[,}\]\s]/.test(text[end])) end++;
      end--;
    }
    if (end !== null && end >= start) {
      try {
        const value = JSON.parse(text.slice(start, end + 1));
        if (kind === "array" ? Array.isArray(value) : typeof value === kind) return value;
      } catch {
        /* valeur illisible: on cherche la suivante */
      }
    }
    from = at + needle.length;
  }
}

export interface EditState {
  /** Identifiant interne («kca://book/…»). */
  bookId: string;
  sessions: unknown[];
  /** Texte de l'avis, converti en texte simple. */
  reviewText: string;
  /** La page contient le champ de l'avis (même vide): un texte vide est alors fiable, pas une lecture manquée. */
  reviewKnown: boolean;
  privateNotes: string;
  postToBlog: boolean;
  addToFeed: boolean;
  spoiler: boolean;
  owned: boolean;
}

export function parseEditPage(html: string): EditState | null {
  const flight = parseFlight(html);
  if (!flight) return null;
  const sessions = (extractProperty(flight, "readingSessions", "array") as unknown[] | undefined) ?? [];
  const first = sessions[0] as { bookId?: unknown } | undefined;
  const bookId =
    (typeof first?.bookId === "string" ? first.bookId : undefined) ??
    flight.match(/"bookId":"(kca:\/\/book\/[^"]+)"/)?.[1] ??
    flight.match(/"id":"(kca:\/\/book\/[^"]+)"/)?.[1];
  if (!bookId) return null;

  const str = (name: string) => extractProperty(flight, name, "string") as string | undefined;
  const bool = (name: string) => extractProperty(flight, name, "boolean") as boolean | undefined;
  return {
    bookId,
    sessions,
    reviewText: reviewToText(str("userFormattedText") ?? str("reviewText") ?? ""),
    reviewKnown: flight.includes('"userFormattedText":') || flight.includes('"reviewText":'),
    privateNotes: str("initialPrivateNotes") ?? str("privateNotes") ?? "",
    postToBlog: bool("initialPostToBlog") === true,
    addToFeed: bool("initialAddToUpdateFeed") !== false,
    spoiler: bool("spoilerStatus") === true,
    owned: bool("isAlreadyOwned") === true,
  };
}

/** Adresses des scripts de la page, où se trouve l'identifiant de la Server Action. Les plus récents d'abord. */
export function chunkPaths(html: string): string[] {
  const paths = new Set<string>();
  for (const tag of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    const src = tag[1].replace(/&amp;/g, "&");
    const path = src.replace(/^https:\/\/www\.goodreads\.com(?=\/_next\/)/, "").split(/[?#]/)[0];
    if (!/^\/_next\/static\/chunks\/[\w./%[\]()@-]+\.js$/.test(path) || path.includes("..")) continue;
    if (/\/polyfills-|\/webpack-|\/app\/not-found-/.test(path)) continue;
    if (path.includes("/app/review/edit/") && path.includes("/error-")) continue;
    paths.add(path);
  }
  return [...paths].reverse();
}

/** Identifiant (32 caractères hexadécimaux ou plus) de la Server Action `name` dans un script du site. */
export function findActionId(source: string, name: string): string | null {
  const label = `"${name}"`;
  for (let from = 0; ; ) {
    const at = source.indexOf(label, from);
    if (at < 0) return null;
    const prefix = source.slice(Math.max(0, at - 220), at);
    const marker = prefix.lastIndexOf("createServerReference");
    if (marker >= 0) {
      const id = prefix.slice(marker).match(/createServerReference[^(]*\(\s*["']([0-9a-f]+)["']/)?.[1];
      if (id && id.length >= 32) return id;
    }
    from = at + label.length;
  }
}

/** Corps et en-têtes de la Server Action de sauvegarde de l'avis. */
export function buildReviewSubmit(
  state: EditState,
  grId: string,
  actionId: string,
  review: { text: string; sessions?: unknown[] },
) {
  const payload = {
    bookId: state.bookId,
    reviewText: review.text,
    spoilerStatus: state.spoiler,
    isOwnedEdition: state.owned,
    privateNotes: state.privateNotes,
    postToBlog: state.postToBlog,
    addToUpdateFeed: state.addToFeed,
    readingSessions: review.sessions ?? state.sessions,
    // Référence à l'état de la page, comme le fait le navigateur.
    initialReadingSessions: review.sessions ? state.sessions : "$0:0:readingSessions",
  };
  // Arbre de routes Next.js de /review/edit/[id] (l'identifiant est celui du livre).
  const tree = `["",{"children":["review",{"children":["edit",{"children":[["id","${grId}","d"],{"children":["__PAGE__",{},null,null]},null,null]}]},null,null]},null,null,true]`;
  const url = `/review/edit/${grId}`;
  return {
    body: JSON.stringify([payload, "/review/edit/[id]"]),
    headers: {
      Accept: "text/x-component",
      "Content-Type": "text/plain;charset=UTF-8",
      "Next-Action": actionId,
      "Next-Router-State-Tree": encodeURIComponent(tree),
      Origin: "https://www.goodreads.com",
      Referer: `https://www.goodreads.com${url}`,
    },
  };
}

/** Goodreads a-t-il confirmé la sauvegarde? Un avis enregistré porte un `legacyId`, et la liste d'erreurs est vide. */
export function submitConfirmed(response: string): boolean {
  if (!/"legacyId":"\d+"/.test(response)) return false;
  const ref = response.match(/"errors":"\$Q(\w+)"/)?.[1];
  if (!ref) return true;
  const row = response.match(new RegExp(`[\\r\\n]${ref}:([^\\r\\n]+)`))?.[1];
  if (!row) return false;
  try {
    const errors = JSON.parse(row);
    return Array.isArray(errors) && errors.length === 0;
  } catch {
    return false;
  }
}

/** Comparaison d'avis insensible aux fins de ligne et aux espaces superflus. */
export const sameText = (a: string, b: string) =>
  a.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim() === b.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
