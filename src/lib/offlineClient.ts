"use client";

import { flushQueue, idbStore, classifyStatus, type QueueItem, type SendResult } from "./offlineQueue";
import { noteInput, reviewInput, type NoteDTO, type NoteInput, type ReviewDTO, type ReviewInput } from "./schemas";

export const QUEUE_EVENT = "br:queue";
export const SYNCED_EVENT = "br:synced";

const notify = (name: string) => window.dispatchEvent(new Event(name));

async function send(item: QueueItem): Promise<SendResult> {
  const res =
    item.kind === "note"
      ? await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload),
        })
      : await fetch("/api/reviews", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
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
    const { sent } = await flushQueue(idbStore, send);
    notify(QUEUE_EVENT);
    if (sent > 0) notify(SYNCED_EVENT);
    return sent;
  } finally {
    flushing = false;
  }
}

export const pendingItems = () => (typeof indexedDB === "undefined" ? Promise.resolve([]) : idbStore.all());

async function enqueue(item: QueueItem) {
  await idbStore.put(item);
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
  try {
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    if (res.ok) return { ok: true, queued: false, data: (await res.json()).notes };
    if (shouldQueue(res.status)) return queue();
    return { ok: false, error: (await res.json().catch(() => null))?.error ?? "Erreur" };
  } catch {
    return queue();
  }
}

export async function saveReview(input: ReviewInput): Promise<Outcome<ReviewDTO | null>> {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Avis invalide" };

  const queue = async (): Promise<Outcome<ReviewDTO | null>> => {
    await enqueue({
      id: `review:${parsed.data.ref}`, // remplace un brouillon d'avis précédent pour ce livre
      kind: "review",
      ref: parsed.data.ref,
      payload: parsed.data,
      createdAt: Date.now(),
    });
    return { ok: true, queued: true };
  };

  if (!navigator.onLine) return queue();
  try {
    const res = await fetch("/api/reviews", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    if (res.ok) return { ok: true, queued: false, data: (await res.json()).review };
    if (shouldQueue(res.status)) return queue();
    return { ok: false, error: (await res.json().catch(() => null))?.error ?? "Erreur" };
  } catch {
    return queue();
  }
}
