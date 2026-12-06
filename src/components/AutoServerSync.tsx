"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Relit Goodreads à l'ouverture et au retour sur l'application (le serveur espace les lectures). */
export function AutoServerSync() {
  const router = useRouter();

  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const res = await fetch("/api/sync/goodreads/run?auto=1", { method: "POST" });
        if (res.ok && (await res.json()).changed) router.refresh();
      } catch {
        /* hors ligne ou serveur arrêté: la prochaine ouverture réessaiera */
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [router]);

  return null;
}
