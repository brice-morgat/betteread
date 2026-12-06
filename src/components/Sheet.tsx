"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dragOffset, shouldDismiss } from "@/lib/swipeDismiss";
import { useVisualViewport } from "@/lib/useVisualViewport";

/** Verrouillage du défilement du fond (position: fixed + restauration du scroll, compteur pour les feuilles imbriquées). */
let lockCount = 0;
let lockedScrollY = 0;

function lockScroll() {
  if (lockCount++ > 0) return;
  lockedScrollY = window.scrollY;
  const b = document.body.style;
  b.position = "fixed";
  b.top = `-${lockedScrollY}px`;
  b.left = "0";
  b.right = "0";
  b.width = "100%";
}

function unlockScroll() {
  if (--lockCount > 0) return;
  lockCount = 0;
  const b = document.body.style;
  b.position = b.top = b.left = b.right = b.width = "";
  window.scrollTo(0, lockedScrollY);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** Pied collant (boutons d'action), au-dessus du clavier et de la barre d'accueil. */
  footer?: React.ReactNode;
  /** Sur tablette et bureau: boîte centrée (défaut) ou panneau latéral droit. Sur téléphone: toujours feuille basse. */
  placement?: "center" | "side";
  /** Masque visuellement le titre (il reste lu par les lecteurs d'écran). */
  hideTitle?: boolean;
  fullHeight?: boolean;
};

export function Sheet({ open, onClose, title, children, footer, placement = "center", hideTitle = false, fullHeight = false }: Props) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [mounted, setMounted] = useState(false);
  const { keyboardInset } = useVisualViewport();
  const drag = useRef<{ y: number; t: number; id: number } | null>(null);

  useEffect(() => setMounted(true), []);

  // Verrouillage du fond, focus initial et retour du focus au déclencheur.
  useEffect(() => {
    if (!open || !mounted) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockScroll();
    const panel = panelRef.current;
    // Focus sur le premier champ de saisie s'il y en a un, sinon sur la feuille elle-même.
    const first = panel?.querySelector<HTMLElement>("[data-autofocus]") ?? null;
    (first ?? panel)?.focus({ preventScroll: true });
    return () => {
      unlockScroll();
      const t = triggerRef.current;
      if (t && document.contains(t)) t.focus({ preventScroll: true });
    };
  }, [open, mounted]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (e.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (items.length === 0) {
      e.preventDefault();
      panel.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  // Glissement vers le bas depuis la poignée / l'en-tête (pointer events, sans bibliothèque).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    drag.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (panelRef.current) panelRef.current.style.transition = "none";
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !panelRef.current) return;
    panelRef.current.style.transform = `translateY(${dragOffset(e.clientY - d.y)}px)`;
  };
  const endDrag = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const panel = panelRef.current;
    if (panel) {
      panel.style.transition = "";
      panel.style.transform = "";
    }
    if (!cancelled && shouldDismiss(e.clientY - d.y, e.timeStamp - d.t)) onCloseRef.current();
  };

  if (!open || !mounted) return null;

  const side = placement === "side";
  return createPortal(
    <div
      className={`fixed inset-0 z-40 flex items-end justify-center bg-foreground/50 ${side ? "md:items-stretch md:justify-end" : "md:items-center"}`}
      style={{ paddingBottom: keyboardInset }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ maxHeight: `calc(100dvh - var(--safe-t) - 1rem - ${keyboardInset}px)` }}
        className={`sheet-panel flex w-full flex-col overflow-hidden bg-surface text-foreground shadow-xl outline-none
          rounded-t-2xl md:max-w-lg ${fullHeight ? "h-dvh md:h-auto" : ""}
          ${side ? "md:max-h-none md:w-96 md:max-w-sm md:rounded-none md:border-l md:border-border md:!max-h-dvh" : "md:rounded-2xl"}`}
      >
        <div
          className="shrink-0 cursor-grab touch-none select-none px-5 pt-2 active:cursor-grabbing md:cursor-auto"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
        >
          <div aria-hidden className="mx-auto mb-2 h-1 w-9 rounded-full bg-border md:hidden" />
          <div className="flex min-h-11 items-center justify-between gap-3">
            <h2 id={titleId} className={hideTitle ? "sr-only" : "min-w-0 truncate font-serif text-lg font-semibold"}>
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Fermer"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-border/40 hover:text-foreground"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-border bg-surface px-5 pt-3 pb-[max(var(--safe-b),0.75rem)]">{footer}</div>
        )}
        {!footer && <div className="shrink-0 pb-[var(--safe-b)]" />}
      </div>
    </div>,
    document.body,
  );
}
