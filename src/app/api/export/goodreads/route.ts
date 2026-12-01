import { auth } from "@/auth";
import { db } from "@/lib/db";
import { buildGoodreadsExport, type ExportBook } from "@/lib/goodreadsCsv";

/** CSV au format Goodreads, à importer sur goodreads.com/review/import (plan B de la synchronisation). */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return new Response("Non connecté", { status: 401 });
  const userId = session.user.id;

  const items = await db.shelfItem.findMany({
    where: { shelf: { userId } },
    include: { shelf: true, book: true },
  });
  const [progress, reviews] = await Promise.all([
    db.readingProgress.findMany({ where: { userId } }),
    db.review.findMany({ where: { userId } }),
  ]);
  const progressBy = new Map(progress.map((p) => [p.bookId, p]));
  const reviewBy = new Map(reviews.map((r) => [r.bookId, r]));

  const byBook = new Map<string, ExportBook>();
  for (const it of items) {
    let entry = byBook.get(it.bookId);
    if (!entry) {
      const p = progressBy.get(it.bookId);
      const r = reviewBy.get(it.bookId);
      let authors: string[] = [];
      try {
        authors = JSON.parse(it.book.authors);
      } catch {
        /* auteurs illisibles: laissés vides */
      }
      entry = {
        title: it.book.title,
        authors,
        isbn13: it.book.isbn13,
        pageCount: it.book.pageCount,
        year: it.book.publishedYear,
        rating: r?.rating ?? null,
        review: r?.content ?? "",
        status: "to-read",
        dateRead: p?.finishedAt ?? null,
        dateAdded: it.addedAt,
        lists: [],
      };
      byBook.set(it.bookId, entry);
    }
    if (it.shelf.kind === "read") entry.status = "read";
    else if (it.shelf.kind === "reading" && entry.status !== "read") entry.status = "reading";
    else if (it.shelf.kind === "custom") entry.lists.push(it.shelf.name);
  }

  const csv = buildGoodreadsExport([...byBook.values()]);
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="betterread-pour-goodreads.csv"',
    },
  });
}
