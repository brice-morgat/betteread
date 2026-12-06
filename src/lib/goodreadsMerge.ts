/**
 * Fusion à trois voies entre Goodreads et BetterRead. Logique pure (aucun accès à la base).
 *  - `base`: dernières valeurs vues chez Goodreads;
 *  - `local`: valeurs actuelles ici;
 *  - `incoming`: valeurs que Goodreads montre maintenant.
 * Un seul côté a changé: on le suit. Les deux: la valeur locale reste et le conflit est noté.
 * Les retraits (note ou date vidée, liste quittée) ne sont suivis qu'avec `removals`: ils reposent sur la forme des
 * pages Goodreads. Sinon la valeur locale reste, le retrait est signalé, et la référence avance quand même: il ne
 * sera donc pas appliqué plus tard à l'improviste.
 * Dans `base` et `incoming`, `undefined` veut dire «non fourni» (jamais «retiré»); `null` veut dire «vide».
 */
import type { GoodreadsRow } from "./goodreadsCsv";
import { sameText } from "./goodreadsEdit";

export const FIELDS = ["status", "rating", "dateStarted", "dateRead"] as const;
export type Field = (typeof FIELDS)[number];

export interface Values {
  status: "read" | "reading" | "to-read" | null;
  rating: number | null;
  dateStarted: string | null; // AAAA-MM-JJ
  dateRead: string | null;
}

export interface Snapshot extends Partial<Values> {
  /** Étagères personnalisées vues chez Goodreads. */
  shelves?: string[];
  /** Un texte d'avis a déjà été reçu: supprimé ici, il ne doit pas revenir. */
  reviewSeen?: boolean;
  /** Statut envoyé d'ici et confirmé: `previous` = valeurs d'avant (`null`: inconnues). */
  pushed?: { at: string; previous: Values["status"][] | null };
  /** Note envoyée d'ici et confirmée: même principe que `pushed`. */
  rated?: { at: string; previous: number[] | null };
  /** Dernier texte d'avis vu chez Goodreads, et quand il a été relu. */
  review?: string;
  reviewAt?: string;
  /** Compte Goodreads changé: les valeurs d'ici ne doivent pas être remplacées à la première vue. */
  keepLocal?: boolean;
}

/** Après un envoi, Goodreads peut encore montrer un moment l'ancien statut: on ne le reprend pas. */
export const PUSH_GRACE_MS = 15 * 60 * 1000;

const fresh = <T extends { at: string }>(memory: T | undefined, now: Date) =>
  memory && now.getTime() - Date.parse(memory.at) < PUSH_GRACE_MS ? memory : undefined;
const recentPush = (base: Snapshot | null, now: Date) => fresh(base?.pushed, now);

/** Ce qu'il faut retenir quand Goodreads confirme l'envoi d'une note. */
export function ratedMemory(base: Snapshot | null, rating: number, now: Date): NonNullable<Snapshot["rated"]> {
  const recent = fresh(base?.rated, now);
  const known = recent?.previous !== null && base?.rating !== undefined;
  const previous = known ? [...(recent?.previous ?? []), ...(base.rating !== null ? [base.rating!] : [])] : [];
  const others = [...new Set(previous)].filter((r) => r !== rating);
  return { at: now.toISOString(), previous: others.length ? others : null };
}

/** Ce qu'il faut retenir quand Goodreads confirme l'envoi de `status`. */
export function pushedMemory(base: Snapshot | null, status: Values["status"], now: Date): NonNullable<Snapshot["pushed"]> {
  const recent = recentPush(base, now);
  const known = recent?.previous !== null && base?.status !== undefined;
  const previous = known ? [...new Set([...(recent?.previous ?? []), base.status!])].filter((s) => s !== status) : [];
  return { at: now.toISOString(), previous: previous.length ? previous : null };
}

export interface Incoming extends Snapshot {
  shelves: string[];
  shelvesComplete: boolean;
}

export interface Conflict {
  local: string | number | null;
  goodreads: string | number | null;
  at: string;
}
/** `lists`: listes quittées sur Goodreads mais conservées ici. */
export type Conflicts = Partial<Record<Field, Conflict>> & { lists?: Conflict & { names: string[] }; review?: Conflict };
export type ConflictKey = keyof Conflicts;
export const CONFLICT_KEYS: readonly ConflictKey[] = [...FIELDS, "lists", "review"];

export type Decision =
  | "absent" // la source ne dit rien de ce champ
  | "first" // jamais vu: le comportement prudent de l'import s'applique
  | "unchanged" // Goodreads n'a pas changé
  | "converged" // les deux côtés ont déjà la même valeur
  | "apply" // seul Goodreads a changé
  | "conflict"; // les deux ont changé: on garde la valeur locale

export interface MergePlan {
  decisions: Record<Field, Decision>;
  addShelves: string[];
  removeShelves: string[];
  /** Retraits de listes non appliqués (`removals` coupé). */
  blockedShelves: string[];
  snapshot: Snapshot;
  conflicts: Conflicts;
}

export const toDay = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const fromDay = (day: string | null | undefined): Date | null => (day ? new Date(`${day}T00:00:00.000Z`) : null);

export function toIncoming(row: GoodreadsRow): Incoming {
  const empty = (f: "rating" | "dateStarted" | "dateRead") => (row.empty?.includes(f) ? null : undefined);
  return {
    status: row.status ?? undefined,
    rating: row.rating ?? empty("rating"),
    dateStarted: toDay(row.dateStarted) ?? empty("dateStarted"),
    dateRead: toDay(row.dateRead) ?? empty("dateRead"),
    shelves: [...new Set(row.customShelves)],
    shelvesComplete: row.allShelves === true,
    reviewSeen: row.review ? true : undefined,
  };
}

/** Synchro depuis une page Goodreads en direct. `statusLocked`: un changement de statut attend d'être envoyé. */
export function planMerge(input: {
  base: Snapshot | null;
  local: Values;
  incoming: Incoming;
  conflicts?: Conflicts;
  statusLocked?: boolean;
  /** Une note attend d'être envoyée. */
  ratingLocked?: boolean;
  /** Suivre aussi les retraits faits sur Goodreads. */
  removals?: boolean;
  now?: Date;
}): MergePlan {
  const { base, local, incoming, statusLocked = false, ratingLocked = false, removals = false, now = new Date() } = input;
  const snapshot: Record<string, unknown> = { ...base };
  const conflicts: Conflicts = { ...input.conflicts };
  const decisions = {} as Record<Field, Decision>;

  // Page d'avant un envoi confirmé: son statut et ses dates sont périmés, on les ignore.
  const pushed = recentPush(base, now);
  if (!pushed) delete snapshot.pushed;
  const stale =
    !!pushed &&
    incoming.status !== undefined &&
    incoming.status !== base?.status &&
    (pushed.previous === null || pushed.previous.includes(incoming.status));

  // De même pour la note: une page qui montre encore l'ancienne (ou aucune) est ignorée.
  const rated = fresh(base?.rated, now);
  if (!rated) delete snapshot.rated;
  const staleRating =
    !!rated &&
    incoming.rating !== undefined &&
    incoming.rating !== base?.rating &&
    (incoming.rating === null || rated.previous === null || rated.previous.includes(incoming.rating));
  const locked = { status: statusLocked, rating: ratingLocked, dateStarted: false, dateRead: false };

  for (const field of FIELDS) {
    const isStale = field === "rating" ? staleRating : stale;
    const seen = isStale ? undefined : incoming[field];
    if (seen === undefined) {
      decisions[field] = "absent";
      continue;
    }
    const before = base?.[field];
    snapshot[field] = seen;

    let d: Decision;
    if (before === undefined) d = "first";
    else if (seen === before) d = "unchanged";
    else if (local[field] === seen) d = "converged";
    else if (local[field] === before && !locked[field] && (seen !== null || removals)) d = "apply";
    else d = "conflict";
    decisions[field] = d;

    if (d === "conflict") conflicts[field] = { local: local[field], goodreads: seen, at: now.toISOString() };
    else if (d === "apply" || local[field] === seen) delete conflicts[field];
  }

  // Étagères: chaque appartenance est oui/non, un changement des deux côtés aboutit au même résultat (pas de conflit).
  const known = base?.shelves;
  const addShelves = incoming.shelves.filter((s) => !known?.includes(s));
  const gone = known && incoming.shelvesComplete ? known.filter((s) => !incoming.shelves.includes(s)) : [];
  if (incoming.shelvesComplete) snapshot.shelves = incoming.shelves;
  else if (known) snapshot.shelves = [...known, ...addShelves];
  if (incoming.reviewSeen) snapshot.reviewSeen = true;

  return {
    decisions,
    addShelves,
    removeShelves: removals ? gone : [],
    blockedShelves: removals ? [] : gone,
    snapshot: snapshot as Snapshot,
    conflicts,
  };
}

/**
 * Import d'un fichier CSV: il peut être ancien, il ne propage donc rien (ajouts seulement, comme avant).
 * Il ne complète que les valeurs jamais vues.
 */
export function planAdditive(input: { base: Snapshot | null; incoming: Incoming; conflicts?: Conflicts }): MergePlan {
  const { base, incoming } = input;
  const snapshot: Record<string, unknown> = { ...base };
  const decisions = {} as Record<Field, Decision>;
  for (const field of FIELDS) {
    decisions[field] = incoming[field] === undefined ? "absent" : "first";
    if (snapshot[field] === undefined && incoming[field] !== undefined) snapshot[field] = incoming[field];
  }
  if (!snapshot.shelves && incoming.shelvesComplete) snapshot.shelves = incoming.shelves;
  if (incoming.reviewSeen) snapshot.reviewSeen = true;
  return {
    decisions,
    addShelves: incoming.shelves,
    removeShelves: [],
    blockedShelves: [],
    snapshot: snapshot as Snapshot,
    conflicts: { ...input.conflicts },
  };
}

export interface ReviewPlan {
  /** Remplacer le texte d'ici par `text`. */
  apply: boolean;
  text: string;
  /** Nouvelle référence: ce que Goodreads montre. */
  base: string;
  conflict: Conflict | null;
}

/**
 * Texte de l'avis, à trois voies. `base`: dernier texte vu chez Goodreads (absent = jamais vu). Un texte d'ici n'est
 * jamais remplacé par un texte vide, et jamais écrasé quand les deux côtés ont changé (conflit, valeur d'ici gardée).
 */
export function planReviewText(input: {
  base: string | undefined;
  local: string;
  incoming: string;
  /** Un envoi du texte d'ici attend. */
  locked: boolean;
  /** L'absence de texte chez Goodreads est fiable: un avis qui y a été effacé l'est aussi ici (si rien n'a changé ici). */
  emptyIsReliable?: boolean;
  now?: Date;
}): ReviewPlan {
  const { base, local, incoming, locked, emptyIsReliable = false, now = new Date() } = input;
  const keep = (): ReviewPlan => ({ apply: false, text: local, base: incoming, conflict: null });
  if (sameText(local, incoming)) return keep();
  const conflict = (): ReviewPlan => ({
    apply: false,
    text: local,
    base: incoming,
    conflict: { local, goodreads: incoming, at: now.toISOString() },
  });

  if (base === undefined) {
    if (!local.trim()) return { apply: !!incoming.trim(), text: incoming, base: incoming, conflict: null };
    return incoming.trim() ? conflict() : keep(); // du texte seulement ici: gardé
  }
  if (sameText(incoming, base)) return { apply: false, text: local, base, conflict: null }; // Goodreads n'a pas changé
  if (sameText(local, base) && !locked) {
    if (incoming.trim()) return { apply: true, text: incoming, base: incoming, conflict: null };
    // Avis effacé chez Goodreads: effacé ici aussi, sauf lecture douteuse.
    return emptyIsReliable ? { apply: true, text: "", base: "", conflict: null } : keep();
  }
  return conflict();
}
