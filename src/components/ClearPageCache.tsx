"use client";

import { useEffect } from "react";

/** Sur les pages de connexion: efface les pages personnelles gardées pour le hors-ligne (même nom que dans sw.js). */
export function ClearPageCache() {
  useEffect(() => {
    if ("caches" in window) caches.delete("betterread-pages-v1").catch(() => {});
  }, []);
  return null;
}
