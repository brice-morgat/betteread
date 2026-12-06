import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Cache des listes de l'accueil avec «dernière liste connue»: elle est servie tout de suite, et
 * rafraîchie en arrière-plan quand elle est périmée. Quand on n'a encore rien, on attend au plus
 * quelques secondes et on affiche ce qui est prêt; le reste continue sans bloquer la page.
 * En mémoire, doublé d'un fichier pour survivre au redémarrage du serveur.
 */
export interface Built<T> {
  items: T[];
  /** Certaines requêtes ont échoué: la liste est peut-être incomplète. */
  degraded?: boolean;
}

/** Permet à la construction d'une liste d'annoncer ce qui est déjà prêt. */
export type Publish<T> = (items: T[]) => void;

interface Entry<T> {
  until: number;
  items: T[];
}

interface Job {
  done: Promise<unknown[]>;
  partial: unknown[];
  deadlineAt: number;
}

const HOUR = 3600_000;
const RETRY_DEGRADED = 10 * 60_000;
const RETRY_EMPTY = 2 * 60_000;
/** Attente maximale d'une rangée, comptée depuis le début de sa construction. */
export const ROW_DEADLINE = 6000;
/** Titres rapprochés en même temps par rangée: chaque rangée avance, aucune ne monopolise la file. */
const PER_LIST = 2;

const memory = new Map<string, Entry<unknown>>();
const jobs = new Map<string, Job>();

const dir = () =>
  process.env.CHARTS_CACHE_DIR ||
  path.join(process.cwd(), process.env.NEXT_DIST_DIR || ".next", "cache", "betterread-lists");

async function readDisk<T>(key: string): Promise<Entry<T> | undefined> {
  try {
    const e = JSON.parse(await readFile(path.join(dir(), `${key}.json`), "utf8")) as Entry<T>;
    return Array.isArray(e.items) && typeof e.until === "number" ? e : undefined;
  } catch {
    return undefined;
  }
}

async function writeDisk<T>(key: string, entry: Entry<T>) {
  try {
    await mkdir(dir(), { recursive: true });
    await writeFile(path.join(dir(), `${key}.json`), JSON.stringify(entry), "utf8");
  } catch {
    /* disque en lecture seule: le cache mémoire suffit */
  }
}

async function lookup<T>(key: string): Promise<Entry<T> | undefined> {
  if (!memory.has(key)) {
    const stored = await readDisk<T>(key);
    // Un autre appel a pu remplir la mémoire pendant la lecture: il est plus récent.
    if (stored && !memory.has(key)) memory.set(key, stored);
  }
  return memory.get(key) as Entry<T> | undefined;
}

/** Ne lève jamais. */
async function refresh<T>(
  key: string,
  build: () => Promise<Built<T>>,
  ttl: number,
  known: Entry<T> | undefined,
): Promise<T[]> {
  let built: Built<T> = { items: [], degraded: true };
  try {
    built = await build();
  } catch (e) {
    console.warn(`[catalogue] ${key}: ${e instanceof Error ? e.message : e}`);
  }

  const worse = !built.items.length || (built.degraded && known && built.items.length < known.items.length);
  if (worse) {
    const items = known?.items ?? [];
    memory.set(key, { items, until: Date.now() + (items.length ? RETRY_DEGRADED : RETRY_EMPTY) });
    return items;
  }
  const entry = { items: built.items, until: Date.now() + (built.degraded ? RETRY_DEGRADED : ttl) };
  memory.set(key, entry);
  await writeDisk(key, entry);
  return entry.items;
}

function startJob<T>(
  key: string,
  build: (publish: Publish<T>) => Promise<Built<T>>,
  ttl: number,
  deadline: number,
  known: Entry<T> | undefined,
): Job {
  const job: Job = { done: Promise.resolve([]), partial: [], deadlineAt: Date.now() + deadline };
  jobs.set(key, job);
  job.done = refresh(key, () => build((items) => void (job.partial = items)), ttl, known).finally(() =>
    jobs.delete(key),
  );
  return job;
}

async function beforeDeadline<T>(job: Job): Promise<T[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<unknown[]>((resolve) => {
    timer = setTimeout(() => resolve(job.partial), Math.max(0, job.deadlineAt - Date.now()));
  });
  try {
    return (await Promise.race([job.done, late])) as T[];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ne lève jamais: au pire une liste vide. Les appels simultanés partagent le même travail,
 * qui continue après la réponse (serveur Node persistant).
 */
export async function cachedList<T>(
  key: string,
  build: (publish: Publish<T>) => Promise<Built<T>>,
  { ttl = 6 * HOUR, deadline = ROW_DEADLINE }: { ttl?: number; deadline?: number } = {},
): Promise<T[]> {
  const known = await lookup<T>(key);
  if (known && Date.now() < known.until) return known.items;
  const job = jobs.get(key) ?? startJob(key, build, ttl, deadline, known);
  if (known?.items.length) return known.items; // périmée mais utile: la suivante sera à jour
  return beforeDeadline<T>(job);
}

/**
 * Applique `resolve` à chaque entrée en gardant leur ordre, et publie au fur et à mesure.
 * Un résultat null est écarté; une exception marque la liste comme incomplète.
 */
export async function resolveList<I, T>(
  inputs: I[],
  resolve: (input: I) => Promise<T | null>,
  publish: Publish<T> = () => {},
): Promise<Built<T>> {
  const found: (T | null)[] = inputs.map(() => null);
  const ready = () => found.filter((x): x is Awaited<T> => x !== null) as T[];
  let degraded = false;
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const i = next++;
      try {
        found[i] = await resolve(inputs[i]);
        if (found[i] !== null) publish(ready());
      } catch {
        degraded = true;
      }
    }
  };
  await Promise.all(Array.from({ length: PER_LIST }, worker));
  return { items: ready(), degraded };
}

/** Attend la fin des rafraîchissements en arrière-plan (tests). */
export async function listsSettled() {
  await Promise.all([...jobs.values()].map((j) => j.done));
}

export function clearListCache() {
  memory.clear();
  jobs.clear();
}
