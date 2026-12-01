/**
 * File d'attente des écritures faites hors ligne (notes, avis).
 * - `flushQueue` est pure (store + envoi injectés): testable sans navigateur.
 * - `idbStore` est l'implémentation IndexedDB, côté navigateur uniquement.
 */
export interface QueueItem {
  /** Note: son clientId. Avis: `review:<ref>` (un seul brouillon d'avis par livre, le dernier gagne). */
  id: string;
  kind: "note" | "review";
  ref: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface QueueStore {
  all(): Promise<QueueItem[]>;
  put(item: QueueItem): Promise<void>;
  remove(id: string): Promise<void>;
}

/** ok: envoyé · retry: garder pour plus tard (réseau, session, serveur) · drop: refusé définitivement. */
export type SendResult = "ok" | "retry" | "drop";

export function classifyStatus(status: number): SendResult {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 408 || status === 429 || status >= 500) return "retry";
  return "drop";
}

export async function flushQueue(
  store: QueueStore,
  send: (item: QueueItem) => Promise<SendResult>,
): Promise<{ sent: number; dropped: number; remaining: number }> {
  const items = (await store.all()).sort((a, b) => a.createdAt - b.createdAt);
  let sent = 0;
  let dropped = 0;
  for (const item of items) {
    const result = await send(item).catch((): SendResult => "retry");
    if (result === "retry") break; // on garde l'ordre: on réessaiera tout le reste plus tard
    await store.remove(item.id);
    if (result === "ok") sent++;
    else dropped++;
  }
  return { sent, dropped, remaining: items.length - sent - dropped };
}

const DB = "betterread-offline";
const STORE = "queue";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const idbStore: QueueStore = {
  all: () => run("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>),
  put: (item) => run("readwrite", (s) => s.put(item)).then(() => undefined),
  remove: (id) => run("readwrite", (s) => s.delete(id)).then(() => undefined),
};
