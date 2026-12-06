/**
 * File d'attente des écritures faites hors ligne (notes, avis, chapitres lus).
 * - `flushQueue` est pure (store + envoi injectés): testable sans navigateur.
 * - `idbStore` est l'implémentation IndexedDB, côté navigateur uniquement.
 */
export interface QueueItem {
  /** Note: son clientId. Avis: `review:<userId>:<ref>`. Chapitre: `chapter:<userId>:<ref>:<n>` (un seul par chapitre, le dernier état gagne). */
  id: string;
  kind: "note" | "review" | "chapter" | "session";
  /** Compte qui a écrit (absent sur les éléments créés avant ce champ). */
  userId?: string;
  ref: string;
  payload: Record<string, unknown>;
  createdAt: number;
  /** Dernier essai: «retry» temporaire, «refused» refus du serveur. Dans les deux cas l'écriture est gardée. */
  failure?: "retry" | "refused";
}

export interface QueueStore {
  all(): Promise<QueueItem[]>;
  put(item: QueueItem): Promise<void>;
  remove(id: string): Promise<void>;
}

/** ok: envoyé · retry: échec temporaire (réseau, session, serveur) · refused: le serveur n'en veut pas. */
export type SendResult = "ok" | "retry" | "refused";

export function classifyStatus(status: number): SendResult {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 408 || status === 429 || status >= 500) return "retry";
  return "refused";
}

const locks = new Map<string, Promise<unknown>>();

/** Une seule écriture à la fois par livre (entre onglets aussi quand le navigateur le permet). */
export function withBookLock<T>(ref: string, task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(`betterread-book:${ref}`, task) as Promise<T>;
  }
  const result = (locks.get(ref) ?? Promise.resolve()).then(task);
  locks.set(
    ref,
    result.catch(() => {}),
  );
  return result;
}

/** Vue de la file limitée à un compte: ce que les autres ont écrit sur l'appareil reste intact et invisible. */
export function forUser(store: QueueStore, userId: string): QueueStore {
  return {
    all: async () => (await store.all()).filter((i) => !i.userId || i.userId === userId),
    put: (item) => store.put({ ...item, userId }),
    remove: (id) => store.remove(id),
  };
}

/**
 * Envoie la file. Rien n'est retiré sans avoir été accepté par le serveur.
 * Un échec temporaire retient les écritures suivantes du même livre (leur ordre compte),
 * jamais celles des autres livres. Un élément refusé ne retient rien.
 */
export async function flushQueue(
  store: QueueStore,
  send: (item: QueueItem) => Promise<SendResult>,
): Promise<{ sent: number; refused: number; remaining: number }> {
  const items = (await store.all()).sort((a, b) => a.createdAt - b.createdAt);
  const held = new Set<string>();
  let sent = 0;
  let refused = 0;
  for (const item of items) {
    if (held.has(item.ref)) continue;
    await withBookLock(item.ref, async () => {
      // Remplacé ou retiré entre-temps (avis réécrit): on ne touche pas à la nouvelle version.
      const unchanged = async () =>
        (await store.all()).some(
          (i) =>
            i.id === item.id &&
            i.createdAt === item.createdAt &&
            JSON.stringify(i.payload) === JSON.stringify(item.payload),
        );
      if (!(await unchanged())) return;
      const result = await send(item).catch((): SendResult => "retry");
      if (result === "retry") held.add(item.ref);
      if (result === "refused") refused++;
      if (result === "ok") sent++;
      if (!(await unchanged())) return;
      if (result === "ok") await store.remove(item.id);
      else await store.put({ ...item, failure: result });
    });
  }
  return { sent, refused, remaining: (await store.all()).length };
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
