import Link from "next/link";
import { Suspense } from "react";
import { auth } from "@/auth";
import { CurrentReadings } from "@/components/CurrentReadings";
import { ReadingGoalCard } from "@/components/ReadingGoalCard";
import { currentYear } from "@/lib/goals";
import { getGoalProgress } from "@/lib/goalsDb";
import { BookBrowser, BookPanelProvider, CoverSection, type CoverItem } from "@/components/BookBrowser";
import { LangToggle } from "@/components/LangToggle";
import { ConvertedRow } from "@/components/ConvertedRow";
import { CURATED_ROWS, type CuratedRow } from "@/data/curated";
import { convertedRows, OL_ROWS } from "@/lib/discover";
import { getLang } from "@/lib/lang";
import { searchBooks } from "@/lib/providers/aggregate";
import { curatedList, popularFrance, popularThisMonth, recentFrance } from "@/lib/providers/charts";
import { bySubject, trending } from "@/lib/providers/openlibrary";
import { APPLE_GENRES, appleGenre } from "@/lib/providers/apple";
import { getTrope, matchTrope } from "@/lib/tropes";
import { TropeChips, TropeLink, TropeResults } from "@/components/TropeDiscovery";

function RowSkeleton({ title }: { title: string }) {
  return (
    <section aria-busy="true">
      <h2 className="mb-3 font-serif text-xl font-semibold">{title}</h2>
      <div className="-mx-5 flex gap-4 overflow-hidden px-5">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="aspect-[2/3] w-[30vw] min-w-28 max-w-36 shrink-0 animate-pulse rounded-lg bg-border" />
        ))}
      </div>
    </section>
  );
}

async function CuratedRowView({ row }: { row: CuratedRow }) {
  const items = await curatedList(row);
  return items.length ? <CoverSection title={row.title} items={items} /> : null;
}

/** Une rangée dont la source est en panne disparaît sans toucher aux autres. */
async function SourceRow({ title, load, min = 1 }: { title: string; load: () => Promise<CoverItem[]>; min?: number }) {
  const items = await load().catch(() => []);
  return items.length >= min ? <CoverSection title={title} items={items} /> : null;
}

function Row({ title, load, min }: { title: string; load: () => Promise<CoverItem[]>; min?: number }) {
  return (
    <Suspense fallback={<RowSkeleton title={title} />}>
      <SourceRow title={title} load={load} min={min} />
    </Suspense>
  );
}

function pageHref(q: string, page: number) {
  return `/?q=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ""}`;
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; trope?: string }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim();
  const page = Math.min(20, Math.max(1, Math.floor(Number(params.page)) || 1));
  const lang = await getLang();
  const trope = getTrope(params.trope ?? "");

  const header = (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold tracking-tight md:text-4xl">Découvrir</h1>
        <Link href="/stats#minuteur" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-sm font-medium">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="14" r="8"/><path d="M12 9v5l3 2M9 2h6m-3 0v4"/></svg>Je lis
        </Link>
      </div>
      <form action="/" role="search" className="sticky top-0 z-10 -mx-5 mb-2 bg-background/95 px-5 pb-1 pt-[max(0.25rem,var(--safe-t))] backdrop-blur md:static md:mx-0 md:px-0">
        <div className="relative">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Titre, auteur ou ISBN…"
          enterKeyHint="search"
          aria-label="Rechercher un livre"
          className="w-full rounded-full border border-border bg-surface pl-12 pr-4 py-3 text-base outline-none focus:border-accent"
        />
        </div>
      </form>
      <div className="mb-5">
        <LangToggle lang={lang} />
      </div>
    </>
  );

  if (trope && !q) {
    return <>{header}<Suspense fallback={<RowSkeleton title={lang === "fr" ? trope.fr : trope.en} />}>
      <TropeResults slug={trope.slug} lang={lang} page={page} />
    </Suspense></>;
  }

  if (q) {
    const theme = matchTrope(q);
    const { results, hasMore, unavailable } = await searchBooks(q, {
      lang: lang === "fr" ? "fr" : undefined,
      page,
    });
    const pageLink = "inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 text-sm";
    return (
      <>
        {header}
        {theme && <TropeLink slug={theme.slug} lang={lang} />}
        {results.length === 0 ? (
          <p className="text-muted">
            {unavailable
              ? "La recherche est momentanément indisponible, réessayez plus tard."
              : page > 1
                ? "Plus de résultats."
                : "Aucun résultat. Essayez un autre titre ou un nom d'auteur."}
          </p>
        ) : (
          <BookBrowser
            key={page}
            sections={[
              {
                title: `Résultats pour « ${q} »${page > 1 ? ` (page ${page})` : ""}`,
                layout: "grid",
                items: results.map((b) => ({ id: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl })),
              },
            ]}
          />
        )}
        <nav aria-label="Pages de résultats" className="mt-8 flex gap-3">
          {page > 1 && (
            <Link href={pageHref(q, page - 1)} className={pageLink}>
              ← Page précédente
            </Link>
          )}
          {hasMore && results.length > 0 && page < 20 && (
            <Link href={pageHref(q, page + 1)} className={`${pageLink} ml-auto`}>
              Page suivante →
            </Link>
          )}
        </nav>
      </>
    );
  }

  // Rappel compact, seulement si un objectif existe pour l'année en cours.
  const session = await auth();
  const goal = session?.user?.id ? await getGoalProgress(session.user.id, currentYear()) : null;

  return (
    <>
      {header}
      {session?.user?.id && (
        <Suspense fallback={null}>
          <CurrentReadings userId={session.user.id} />
        </Suspense>
      )}
      {goal && <ReadingGoalCard progress={goal} year={goal.year} compact />}
      <BookPanelProvider>
        <div className="space-y-10">
          <TropeChips lang={lang} />
          {lang === "fr" ? (
            <>
              {/* min: une rangée de un ou deux titres n'apporte rien. */}
              <Row title="Populaires en France (ebooks Apple Books)" load={popularFrance} min={3} />
              <Row title="Nouveautés récentes" load={() => recentFrance()} min={3} />
              {convertedRows(lang).map((row) => (
                <Suspense key={row.key} fallback={<RowSkeleton title={row.title} />}>
                  <ConvertedRow row={row} />
                </Suspense>
              ))}
              {APPLE_GENRES.map(([term, title]) => (
                <Row key={term} title={title} load={() => appleGenre(term)} min={3} />
              ))}
              {CURATED_ROWS.map((row) => (
                <Suspense key={row.title} fallback={<RowSkeleton title={row.title} />}>
                  <CuratedRowView row={row} />
                </Suspense>
              ))}
            </>
          ) : (
            <>
              <Row title="Sorties populaires du mois (Goodreads)" load={() => popularThisMonth()} min={3} />
              <Row title="Tendances du moment" load={() => trending(20)} />
              {OL_ROWS.map((r) => (
                <Row key={r.subject} title={r.title} load={() => bySubject(r.subject, 20)} />
              ))}
            </>
          )}
        </div>
      </BookPanelProvider>
    </>
  );
}
