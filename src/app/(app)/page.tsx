import { Suspense } from "react";
import { BookBrowser, BookPanelProvider, CoverSection } from "@/components/BookBrowser";
import { LangToggle } from "@/components/LangToggle";
import { CURATED_ROWS, type CuratedRow } from "@/data/curated";
import { getLang } from "@/lib/lang";
import { resolveCurated, searchBooks } from "@/lib/providers/aggregate";
import { bySubject, trending } from "@/lib/providers/openlibrary";

const OL_ROWS: { title: string; subject: string }[] = [
  { title: "Science-fiction", subject: "science_fiction" },
  { title: "Fantasy", subject: "fantasy" },
  { title: "Policier & thriller", subject: "mystery_and_detective_stories" },
  { title: "Romance", subject: "romance" },
  { title: "Histoire", subject: "history" },
];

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
  const found = await Promise.allSettled(row.books.map(([t, a]) => resolveCurated(t, a)));
  const items = found.flatMap((r) =>
    r.status === "fulfilled" && r.value
      ? [{ id: r.value.id, title: r.value.title, authors: r.value.authors, coverUrl: r.value.coverUrl }]
      : [],
  );
  return items.length ? <CoverSection title={row.title} items={items} /> : null;
}

async function OpenLibraryRow({ title, load }: { title: string; load: () => ReturnType<typeof trending> }) {
  const items = await load().catch(() => []);
  return items.length ? <CoverSection title={title} items={items} /> : null;
}

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = (await searchParams).q?.trim();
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
    const results = await searchBooks(q, 24, lang === "fr" ? "fr" : undefined);
    return (
      <>
        {header}
        {results.length === 0 ? (
          <p className="text-muted">Aucun résultat. Essayez un autre titre ou un nom d&apos;auteur.</p>
        ) : (
          <BookBrowser
            sections={[
              {
                title: `Résultats pour « ${q} »`,
                layout: "grid",
                items: results.map((b) => ({ id: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl })),
              },
            ]}
          />
        )}
      </>
    );
  }

  return (
    <>
      {header}
      <BookPanelProvider>
        <div className="space-y-10">
          {lang === "fr" ? (
            CURATED_ROWS.map((row) => (
              <Suspense key={row.title} fallback={<RowSkeleton title={row.title} />}>
                <CuratedRowView row={row} />
              </Suspense>
            ))
          ) : (
            <>
              <Suspense fallback={<RowSkeleton title="Tendances du moment" />}>
                <OpenLibraryRow title="Tendances du moment" load={() => trending(20)} />
              </Suspense>
              {OL_ROWS.map((r) => (
                <Suspense key={r.subject} fallback={<RowSkeleton title={r.title} />}>
                  <OpenLibraryRow title={r.title} load={() => bySubject(r.subject, 20)} />
                </Suspense>
              ))}
            </>
          )}
        </div>
      </BookPanelProvider>
    </>
  );
}
