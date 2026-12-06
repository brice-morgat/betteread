"use client";

import { USER_HEADER } from "./requestUser";
import { requestGoodreadsSync } from "./goodreadsPopup";
import {
  classifyStatus,
  flushQueue,
  forUser,
  idbStore,
  withBookLock,
  type QueueItem,
  type SendResult,
} from "./offlineQueue";
import { noteInput, reviewInput, type NoteDTO, type NoteInput, type ReviewDTO, type ReviewInput } from "./schemas";

export const QUEUE_EVENT = "br:queue";
export const SYNCED_EVENT = "br:synced";

const notify = (name: string) => window.dispatchEvent(new Event(name));

let userId = "";
export const setCurrentUser = (id: string) => void (userId = id);
export const currentUser = () => userId;
const store = () => forUser(idbStore, userId);
const headers = (owner: string) => ({ "Content-Type": "application/json", [USER_HEADER]: owner });

async function send(item: QueueItem): Promise<SendResult> {
  const res =
    item.kind === "note"
      ? await fetch("/api/notes", {
          method: "POST",
          headers: headers(item.userId ?? userId),
          body: JSON.stringify(item.payload),
        })
      : await fetch("/api/reviews", {
          method: "PUT",
          headers: headers(item.userId ?? userId),
          body: JSON.stringify(item.payload),
        });
  return classifyStatus(res.status);
}

let flushing = false;

/** Rejoue la file. Retourne le nombre d'éléments envoyés. */
export async function syncNow(): Promise<number> {
  if (flushing || typeof indexedDB === "undefined") return 0;
  flushing = true;
  try {
    const { sent } = await flushQueue(store(), send);
    notify(QUEUE_EVENT);
    if (sent > 0) notify(SYNCED_EVENT);
    return sent;
  } finally {
    flushing = false;
  }
}

export const pendingItems = () => (typeof indexedDB === "undefined" ? Promise.resolve([]) : store().all());

/** Abandon demandé par l'utilisateur: seul cas où une écriture non envoyée est effacée. */
export async function discardPending(id: string) {
  await store().remove(id);
  notify(QUEUE_EVENT);
}

/** Des écritures plus anciennes sur ce livre attendent encore: la nouvelle doit passer après elles. */
async function hasOlderWaiting(ref: string) {
  const items = await pendingItems().catch(() => []);
  return items.some((i) => i.kind === "note" && i.ref === ref && i.failure !== "refused");
}

async function enqueue(item: QueueItem) {
  await store().put(item);
  notify(QUEUE_EVENT);
}

type Outcome<T> = { ok: true; data: T; queued: false } | { ok: true; queued: true } | { ok: false; error: string };

/** Réseau absent ou serveur en panne: on garde l'écriture pour plus tard. */
const shouldQueue = (status: number) => classifyStatus(status) === "retry";

export async function saveNote(input: NoteInput): Promise<Outcome<NoteDTO[]>> {
  const clientId = crypto.randomUUID();
  const parsed = noteInput.safeParse({ ...input, clientId });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Note invalide" };

  const queue = async (): Promise<Outcome<NoteDTO[]>> => {
    await enqueue({
      id: clientId,
      kind: "note",
      ref: parsed.data.ref,
      payload: parsed.data,
      createdAt: Date.now(),
    });
    return { ok: true, queued: true };
  };

  if (!navigator.onLine) return queue();
  if (await hasOlderWaiting(parsed.data.ref)) {
    const queued = await queue();
    void syncNow();
    return queued;
  }
  try {
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: headers(userId),
      body: JSON.stringify(parsed.data),
    });
    if (res.ok) return { ok: true, queued: false, data: (await res.json()).notes };
    if (shouldQueue(res.status)) return queue();
    return { ok: false, error: (await res.json().catch(() => null))?.error ?? "Erreur" };
  } catch {
    return queue();
  }
}

/** L'avis vient d'être enregistré: une version plus ancienne encore en file ne doit pas l'écraser ensuite. */
async function dropQueuedReview(ref: string, keep?: string) {
  if (typeof indexedDB === "undefined") return;
  const stale = (await store().all()).filter((i) => i.kind === "review" && i.ref === ref && i.id !== keep);
  await Promise.all(stale.map((i) => store().remove(i.id)));
  if (stale.length) notify(QUEUE_EVENT);
}

export async function saveReview(input: ReviewInput): Promise<Outcome<ReviewDTO | null>> {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Avis invalide" };

  const queue = async (): Promise<Outcome<ReviewDTO | null>> => {
    const id = `review:${userId}:${parsed.data.ref}`; // remplace un brouillon d'avis précédent pour ce livre
    await enqueue({
      id,
      kind: "review",
      ref: parsed.data.ref,
      payload: parsed.data,
      createdAt: Date.now(),
    });
    // Aucune version plus ancienne ne doit rester en file (identifiants d'anciens formats compris).
    await dropQueuedReview(parsed.data.ref, id);
    return { ok: true, queued: true };
  };

  if (!navigator.onLine) return queue();
  try {
    // Sous verrou: un ancien avis en cours d'envoi ne doit pas arriver après celui-ci.
    const res = await withBookLock(parsed.data.ref, async () => {
      const res = await fetch("/api/reviews", {
        method: "PUT",
        headers: headers(userId),
        body: JSON.stringify(parsed.data),
      });
      if (res.ok) await dropQueuedReview(parsed.data.ref).catch(() => {});
      return res;
    });
    if (res.ok) {
      const json = await res.json();
      if (json.sync?.queued) requestGoodreadsSync(json.sync.url);
      return { ok: true, queued: false, data: json.review };
    }
    if (shouldQueue(res.status)) return queue();
    return { ok: false, error: (await res.json().catch(() => null))?.error ?? "Erreur" };
  } catch {
    return queue();
  }
}
