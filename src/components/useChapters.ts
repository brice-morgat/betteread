"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ChapterStateDTO } from "@/lib/chaptersCore";
import { pendingItems, QUEUE_EVENT, saveChapterRead, saveChapterTitles, saveChapterTotal } from "@/lib/offlineClient";

export interface ChapterView {
  /** Chapitres lus, en comptant ceux marqués hors ligne et pas encore envoyés. */
  read: Set<number>;
  /** Nombre de notes par chapitre, en comptant celles en attente d'envoi. */
  noteCounts: Record<number, number>;
  /** Chapitres dont le dernier état attend d'être envoyé. */
  waiting: Set<number>;
}

/** État des chapitres d'un livre: données du serveur + écritures encore en file locale (hors ligne). */
export function useChapters(bookRef: string, initial: ChapterStateDTO) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [pendingReads, setPendingReads] = useState<Record<number, boolean>>({});
  const [pendingNotes, setPendingNotes] = useState<Record<number, number>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Le serveur peut renvoyer un état plus récent (après synchro ou rafraîchissement): on le reprend.
  const server = JSON.stringify(initial);
  useEffect(() => setState(JSON.parse(server) as ChapterStateDTO), [server]);

  const loadPending = useCallback(async () => {
    const items = await pendingItems().catch(() => []);
    const reads: Record<number, boolean> = {};
    const notes: Record<number, number> = {};
    for (const i of items) {
      if (i.ref !== bookRef) continue;
      const chapter = i.payload.chapter;
      if (typeof chapter !== "number") continue;
      if (i.kind === "chapter") reads[chapter] = Boolean(i.payload.read);
      if (i.kind === "note") notes[chapter] = (notes[chapter] ?? 0) + 1;
    }
    setPendingReads(reads);
    setPendingNotes(notes);
  }, [bookRef]);

  useEffect(() => {
    loadPending();
    window.addEventListener(QUEUE_EVENT, loadPending);
    return () => window.removeEventListener(QUEUE_EVENT, loadPending);
  }, [loadPending]);

  const view = useMemo<ChapterView>(() => {
    const read = new Set(state.read);
    for (const [c, r] of Object.entries(pendingReads)) {
      if (r) read.add(Number(c));
      else read.delete(Number(c));
    }
    const noteCounts = { ...state.noteCounts };
    for (const [c, n] of Object.entries(pendingNotes)) noteCounts[Number(c)] = (noteCounts[Number(c)] ?? 0) + n;
    return { read, noteCounts, waiting: new Set(Object.keys(pendingReads).map(Number)) };
  }, [state, pendingReads, pendingNotes]);

  /** Marque un chapitre lu ou non lu. Hors ligne: gardé sur l'appareil et affiché tout de suite. */
  const setRead = useCallback(
    async (chapter: number, read: boolean) => {
      setBusy(true);
      setError(null);
      const res = await saveChapterRead({ ref: bookRef, chapter, read });
      setBusy(false);
      if (!res.ok) return setError(res.error);
      const what = read ? "marqué comme lu" : "remis en non lu";
      if (res.queued) {
        setMessage(`Chapitre ${chapter} ${what}, en attente de synchronisation.`);
        return;
      }
      setState(res.data.chapters);
      setMessage(`Chapitre ${chapter} ${what}.`);
      router.refresh(); // progression, bandeau «En cours», récap
    },
    [bookRef, router],
  );

  /**
   * Après confirmation de l'utilisateur: marque lus tous les chapitres non lus avant `chapter`.
   * Retourne vrai si tout a été enregistré (ou mis en file hors ligne).
   */
  const readBefore = useCallback(
    async (chapter: number): Promise<boolean> => {
      const missing: number[] = [];
      for (let c = 1; c < chapter; c++) if (!view.read.has(c)) missing.push(c);
      setBusy(true);
      setError(null);
      let queued = false;
      for (const c of missing) {
        const res = await saveChapterRead({ ref: bookRef, chapter: c, read: true });
        if (!res.ok) {
          setBusy(false);
          setError(res.error);
          return false;
        }
        if (res.queued) queued = true;
        else setState(res.data.chapters);
      }
      setBusy(false);
      setMessage(
        `Chapitres ${missing[0]} à ${missing[missing.length - 1]} marqués comme lus${queued ? ", en attente de synchronisation" : ""}.`,
      );
      router.refresh();
      return true;
    },
    [bookRef, router, view.read],
  );

  /** Définit le nombre de chapitres (null = retirer). Retourne un message d'erreur, sinon null. */
  const setTotal = useCallback(
    async (total: number | null): Promise<string | null> => {
      const res = await saveChapterTotal(bookRef, total);
      if (!res.ok) return res.error;
      if (!res.queued) setState(res.data);
      router.refresh();
      return null;
    },
    [bookRef, router],
  );

  /**
   * Enregistre le nombre de chapitres puis les titres (en ligne seulement). `total` null = retirer.
   * Retourne un message d'erreur, sinon null.
   */
  const saveEdit = useCallback(
    async (total: number | null, titles: string[]): Promise<string | null> => {
      if (total === null) return setTotal(null);
      if (total !== state.total) {
        const res = await saveChapterTotal(bookRef, total);
        if (!res.ok) return res.error;
        if (!res.queued) setState(res.data);
      }
      const same = JSON.stringify(titles) === JSON.stringify(Array.from({ length: total }, (_, i) => state.titles[i] ?? ""));
      if (!same) {
        const res = await saveChapterTitles(bookRef, titles);
        if (!res.ok) return res.error;
        if (!res.queued) setState(res.data);
      }
      router.refresh();
      return null;
    },
    [bookRef, router, setTotal, state.total, state.titles],
  );

  return { state, view, message, error, busy, setRead, readBefore, setTotal, saveEdit, refresh: () => router.refresh() };
}
