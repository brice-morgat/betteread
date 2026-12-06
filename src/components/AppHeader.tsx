"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

type Props = {
  title: string;
  /** Page profonde: affiche un bouton retour (historique du navigateur, avec `backHref` en secours). */
  backHref?: string;
  /** Action à droite (bouton 44 px, menu ⋯…). */
  action?: React.ReactNode;
};

/** En-tête compact: 48 px + safe-top, collant sur téléphone, dans le flux sur tablette et bureau. */
export function AppHeader({ title, backHref, action }: Props) {
  const router = useRouter();
  const back = () => {
    if (window.history.length > 1 && document.referrer.startsWith(`${window.location.origin}/`)) router.back();
    else if (backHref) router.push(backHref);
  };
  return (
    <header className="sticky top-0 z-20 -mx-5 mb-4 bg-background/90 px-5 pt-[var(--safe-t)] backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
      <div className="flex h-12 items-center gap-1">
        {backHref && (
          <>
            <button
              type="button"
              onClick={back}
              aria-label="Retour"
              className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-border/40 md:hidden"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <Link href={backHref} className="hidden min-h-11 items-center text-sm text-muted hover:text-foreground md:mr-3 md:flex">
              ← Retour
            </Link>
          </>
        )}
        <h1 className="min-w-0 flex-1 truncate font-serif text-lg font-semibold md:text-2xl">{title}</h1>
        {action && <div className="-mr-2 flex shrink-0 items-center md:mr-0">{action}</div>}
      </div>
    </header>
  );
}
