import { getState, setProgress } from "./library";
import { hasSession } from "./goodreadsSession";
import { enqueueProgress, enqueueShelve, syncPageFor } from "./syncOps";

export interface ProgressPush {
  /** Un envoi vers Goodreads est à faire par le serveur (à lancer après la réponse, avec `after`). */
  pushByServer: boolean;
  /** Sans session serveur: lien de synchro à proposer au navigateur. */
  sync: { queued: boolean; url: string } | null;
}

/**
 * Enregistre la progression (page ou %), puis met en file l'envoi vers Goodreads:
 * changement de statut éventuel («en cours») et progression. Partagé par /api/library (curseur) et /api/chapters/read.
 */
export async function applyProgress(
  userId: string,
  bookId: string,
  input: { currentPage?: number; percent?: number },
): Promise<ProgressPush> {
  const started = await setProgress(userId, bookId, input);
  let pushByServer = false;
  let sync: ProgressPush["sync"] = null;
  if (await enqueueShelve(userId, bookId, started)) {
    if (await hasSession(userId)) pushByServer = true;
    else sync = { queued: true, url: await syncPageFor(bookId) };
  }
  const { progress } = await getState(userId, bookId);
  if (progress && (await enqueueProgress(userId, bookId, progress.percent))) pushByServer = true;
  return { pushByServer, sync };
}
