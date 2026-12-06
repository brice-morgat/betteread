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

function RowSkeleton({ title }: { title: string }) {
  return (
    <section aria-busy="true">
      <h2 className="mb-3 font-serif text-xl font-semibold">{title}</h2>
      <div className="-mx-5 flex gap-4 overflow-hidden px-5">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="aspect-[2/3] w-32 shrink-0 animate-pulse rounded-lg bg-border sm:w-40" />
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
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim();
  const page = Math.min(20, Math.max(1, Math.floor(Number(params.page)) || 1));
  const lang = await getLang();

  const header = (
    <>
      <form action="/" className="mb-4">
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Rechercher un titre, un auteur, un ISBN…"
          aria-label="Rechercher un livre"
          className="w-full rounded-full border border-border bg-surface px-5 py-3 text-base outline-none focus:border-accent"
        />
      </form>
      <div className="mb-8">
        <LangToggle lang={lang} />
      </div>
    </>
  );

  if (q) {
    const { results, hasMore, unavailable } = await searchBooks(q, {
      lang: lang === "fr" ? "fr" : undefined,
      page,
    });
    const pageLink = "rounded-lg border border-border px-4 py-2 text-sm";
    return (
      <>
        {header}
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
      {goal && <ReadingGoalCard progress={goal} year={goal.year} compact />}
      {session?.user?.id && (
        <Suspense fallback={null}>
          <CurrentReadings userId={session.user.id} />
        </Suspense>
      )}
      <BookPanelProvider>
        <div className="space-y-10">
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
