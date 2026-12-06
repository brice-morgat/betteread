import Link from "next/link";
import { Suspense } from "react";
import { auth } from "@/auth";
import { setLang } from "@/app/actions";
import { TROPES } from "@/data/tropes";
import { db } from "@/lib/db";
import { bookHrefSync } from "@/lib/library";
import { detectTropes, tropeHref, tropeLabel, type TropeLang } from "@/lib/tropes";
import { TROPE_PAGE_SIZE, tropePage } from "@/lib/providers/tropes";
import { BookBrowser } from "./BookBrowser";
import { BookCover } from "./BookCover";

const chip = "inline-flex min-h-11 shrink-0 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium hover:border-accent focus-visible:ring-2 focus-visible:ring-accent";

export function TropeChips({ lang }: { lang: TropeLang }) {
  return (
    <section aria-label="Par thème">
      <h2 className="mb-3 font-serif text-xl font-semibold">Par thème</h2>
      <nav aria-label="Thèmes de lecture" className="flex gap-2 overflow-x-auto pb-2">
        {TROPES.filter((t) => t.seeds?.length).slice(0, 12).map((t) =>
          <Link className={chip} href={tropeHref(t.slug)} key={t.slug} prefetch={false}>{tropeLabel(t.slug, lang)}</Link>)}
      </nav>
    </section>
  );
}

export function TropeLink({ slug, lang }: { slug: string; lang: TropeLang }) {
  return <Link href={tropeHref(slug)} className={`${chip} mb-5`}>Voir le thème « {tropeLabel(slug, lang)} »</Link>;
}

async function TaggedBooks({ slug }: { slug: string }) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const books = await db.book.findMany({
    where: { OR: [{ bookTags: { some: { userId, slug } } }, { shelfItems: { some: { shelf: { userId } } } }] },
    include: { externalRefs: true, bookTags: { where: { userId, slug }, select: { slug: true } } },
    orderBy: { title: "asc" },
  });
  const items = books.filter((b) => {
    if (b.bookTags.length) return true;
    let authors: string[] = [];
    try { authors = JSON.parse(b.authors); } catch { /* ancienne fiche incomplète */ }
    return detectTropes({ title: b.title, authors, description: b.description ?? undefined }).some((t) => t.slug === slug);
  });
  if (!items.length) return null;
  return <section>
    <h2 className="mb-3 font-serif text-xl font-semibold">Dans vos livres</h2>
    <div className="flex gap-4 overflow-x-auto pb-3">{items.map((book) =>
      <Link key={book.id} href={bookHrefSync(book)} className="w-24 shrink-0 sm:w-32">
        <BookCover src={book.coverUrl ?? undefined} title={book.title} className="w-full" />
        <span className="mt-2 line-clamp-2 text-sm font-medium">{book.title}</span>
      </Link>)}</div>
  </section>;
}

const pageLink = "inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm";

async function Suggestions({ slug, lang, page }: { slug: string; lang: TropeLang; page: number }) {
  const items = await tropePage(slug, lang, page);
  const href = (n: number) => `${tropeHref(slug)}${n > 1 ? `&page=${n}` : ""}`;
  const nav = (
    <nav aria-label="Pages de résultats" className="flex items-center justify-between gap-3">
      {page > 1 ? <Link className={pageLink} href={href(page - 1)}>← Page précédente</Link> : <span />}
      {page > 1 && <span className="text-sm text-muted">Page {page}</span>}
      {items.length >= TROPE_PAGE_SIZE / 2 && page < 10 ? <Link className={pageLink} href={href(page + 1)}>Plus de livres →</Link> : <span />}
    </nav>
  );
  if (items.length >= 3 || page > 1) return <div className="space-y-6">
    {items.length ? <BookBrowser key={page} sections={[{ title: page > 1 ? `À découvrir, page ${page}` : "À découvrir", items, layout: "grid" }]} />
      : <p className="text-sm text-muted">Plus de livres trouvés pour ce thème.</p>}
    {nav}
  </div>;
  return <div className="text-sm text-muted">
    <p>Peu de livres trouvés pour ce thème pour l’instant.</p>
    {lang === "fr" && <form action={setLang.bind(null, "all")}>
      <button className="inline-flex min-h-11 items-center text-accent underline">Voir aussi toutes les langues</button>
    </form>}
  </div>;
}

export function TropeResults({ slug, lang, page = 1 }: { slug: string; lang: TropeLang; page?: number }) {
  return <div className="space-y-7">
    <div>
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted">← Découvrir</Link>
      <h1 className="font-serif text-3xl font-semibold">{tropeLabel(slug, lang)}</h1>
    </div>
    {page === 1 && <Suspense fallback={null}><TaggedBooks slug={slug} /></Suspense>}
    <Suspense key={page} fallback={<p role="status" className="text-sm text-muted">Recherche de livres…</p>}>
      <Suggestions slug={slug} lang={lang} page={page} />
    </Suspense>
  </div>;
}
