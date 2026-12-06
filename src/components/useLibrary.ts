"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { requestGoodreadsSync } from "@/lib/goodreadsPopup";
import type { LibraryState } from "@/lib/library";

export interface ListInfo {
  id: string;
  name: string;
}

type Body = Record<string, unknown>;

/** Appelle /api/library et garde l'état local synchronisé avec la réponse du serveur. */
export function useLibrary(initial: LibraryState, initialLists: ListInfo[]) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [lists, setLists] = useState(initialLists);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Rafraîchissement après une synchro Goodreads: l'écran reprend ce que le serveur connaît.
  const server = JSON.stringify(initial);
  useEffect(() => setState(JSON.parse(server) as LibraryState), [server]);

  const call = useCallback(
    async (body: Body) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Erreur");
        if (json.library) setState(json.library);
        if (json.sync?.queued) requestGoodreadsSync(json.sync.url);
        if (json.lists) setLists(json.lists);
        router.refresh(); // met à jour les pages serveur (Mes listes)
        return json;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erreur");
      } finally {
        setBusy(false);
      }
    },
    [router],
  );

  return { state, setState, lists, error, busy, call };
}
