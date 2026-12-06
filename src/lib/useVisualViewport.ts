"use client";

import { useEffect, useState } from "react";
import { isKeyboardOpen, keyboardInset } from "./keyboardInset";

/** Hauteur du clavier virtuel (px) et état ouvert/fermé, d'après window.visualViewport (iOS 16+). 0 / false sans clavier ou sans API. */
export function useVisualViewport(): { keyboardInset: number; keyboardOpen: boolean } {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setInset(keyboardInset(window.innerHeight, vv));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return { keyboardInset: inset, keyboardOpen: isKeyboardOpen(inset) };
}
