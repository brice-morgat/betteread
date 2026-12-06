/** Fusion des fiches en double, sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-dup-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
let dup: typeof import("./duplicateBooks");
let lib: typeof import("./library");
let importer: typeof import("./importGoodreads");

beforeAll(async () => {
  ({ db } = await import("./db"));
  const root = path.resolve(process.cwd(), "prisma/migrations");
  for (const name of fs.readdirSync(root).sort()) {
    const file = path.join(root, name, "migration.sql");
    if (!fs.existsSync(file)) continue;
    const sql = fs.readFileSync(file, "utf8").replace(/^\s*--.*$/gm, "");
    for (const statement of sql.split(";").map((s) => s.trim())) {
      if (statement) await db.$executeRawUnsafe(statement);
    }
  }
  dup = await import("./duplicateBooks");
  lib = await import("./library");
  importer = await import("./importGoodreads");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
async function setup() {
  const id = String(++n);
  const user = await db.user.create({ data: { email: `dup${id}@test.local`, passwordHash: "x" } });
  const book = (title: string, extra: { isbn13?: string; authors?: string[] } = {}) =>
    db.book.create({ data: { title, authors: JSON.stringify(extra.authors ?? ["Alex Michaelides"]), isbn13: extra.isbn13 } });
  return { userId: user.id, book, id };
}

describe("même livre par deux chemins", () => {
  it("un livre Goodreads sans ISBN reprend la fiche existante (même titre, même auteur)", async () => {
    const t = await setup();
    const existing = await t.book(`Dans son silence ${t.id}`, { isbn13: `97800000${t.id.padStart(5, "0")}` });
    const summary = await importer.importGoodreadsRows(
      t.userId,
      [
        {
          goodreadsId: `gr${t.id}`,
          title: `Dans son silence ${t.id}`,
          authors: ["Alex Michaelides"],
          rating: null,
          status: "to-read",
          customShelves: [],
          review: "",
          privateNotes: "",
        },
      ],
      { live: true },
    );
    expect(summary.booksCreated).toBe(0);
    expect((await lib.getState(t.userId, existing.id)).status).toBe("to-read");
    expect(await db.externalRef.count({ where: { bookId: existing.id, provider: "goodreads" } })).toBe(1);
  });

  it("ne confond pas deux tomes, ni deux auteurs", async () => {
    const t = await setup();
    await t.book(`Série ${t.id} - Tome 1`, { authors: ["A. Auteur"] });
    expect(await dup.findSameWork({ title: `Série ${t.id} - Tome 2`, authors: ["A. Auteur"] })).toBeNull();
    expect(await dup.findSameWork({ title: `Série ${t.id} - Tome 1`, authors: ["B. Autre"] })).toBeNull();
    expect(await dup.findSameWork({ title: `Série ${t.id} - Tome 1`, authors: ["A. Auteur"] })).not.toBeNull();
  });

  it("fusionne deux fiches déjà en double sans rien perdre", async () => {
    const t = await setup();
    const withIsbn = await t.book(`Livre double ${t.id}`, { isbn13: `97811111${t.id.padStart(5, "0")}` });
    const without = await t.book(`Livre double ${t.id}`);
    await db.externalRef.create({ data: { bookId: without.id, provider: "goodreads", externalId: `x${t.id}` } });
    await lib.setStatus(t.userId, without.id, "reading");
    await lib.setStatus(t.userId, withIsbn.id, "to-read"); // les deux ont un statut: celui de la fiche gardée reste
    await db.readingNote.create({ data: { userId: t.userId, bookId: without.id, content: "ma note" } });
    await db.review.create({ data: { userId: t.userId, bookId: without.id, rating: 4, content: "avis" } });
    await db.goodreadsSnapshot.create({ data: { userId: t.userId, bookId: without.id, data: '{"status":"reading"}' } });

    expect(await dup.mergeDuplicates(t.userId)).toBe(1);
    expect(await db.book.findUnique({ where: { id: without.id } })).toBeNull();
    expect((await lib.getState(t.userId, withIsbn.id)).status).toBe("to-read");
    expect(await db.shelfItem.count({ where: { bookId: withIsbn.id, shelf: { userId: t.userId } } })).toBe(1);
    expect(await db.externalRef.count({ where: { bookId: withIsbn.id, provider: "goodreads" } })).toBe(1);
    expect(await db.readingNote.count({ where: { bookId: withIsbn.id } })).toBe(1);
    expect(await db.review.count({ where: { bookId: withIsbn.id, rating: 4 } })).toBe(1);
    expect(await db.goodreadsSnapshot.count({ where: { bookId: withIsbn.id } })).toBe(1);
    expect(await dup.mergeDuplicates(t.userId)).toBe(0);
  });
});

describe("fusion: chapitres", () => {
  it("reprend les chapitres lus de drop sans doublon, garde le nombre de chapitres de keep et les notes avec leur chapitre", async () => {
    const t = await setup();
    const keep = await t.book(`Chapitres ${t.id}`, { isbn13: `97822222${t.id.padStart(5, "0")}` });
    const drop = await t.book(`Chapitres ${t.id}`);
    await db.bookChapters.create({ data: { userId: t.userId, bookId: keep.id, total: 12 } });
    await db.bookChapters.create({ data: { userId: t.userId, bookId: drop.id, total: 30 } });
    for (const chapter of [1, 2]) await db.chapterRead.create({ data: { userId: t.userId, bookId: keep.id, chapter } });
    for (const chapter of [2, 3]) await db.chapterRead.create({ data: { userId: t.userId, bookId: drop.id, chapter } });
    await db.readingNote.create({ data: { userId: t.userId, bookId: drop.id, content: "ch5", chapter: 5 } });

    await db.$transaction((tx) => dup.mergeBookInto(keep.id, drop.id, tx));

    const read = await db.chapterRead.findMany({ where: { userId: t.userId, bookId: keep.id }, orderBy: { chapter: "asc" } });
    expect(read.map((r) => r.chapter)).toEqual([1, 2, 3]);
    expect((await db.bookChapters.findMany({ where: { userId: t.userId } })).map((b) => b.total)).toEqual([12]);
    expect((await db.readingNote.findFirstOrThrow({ where: { bookId: keep.id } })).chapter).toBe(5);
  });

  it("reprend le nombre de chapitres de drop quand keep n'en a pas", async () => {
    const t = await setup();
    const keep = await t.book(`Chapitres B ${t.id}`, { isbn13: `97833333${t.id.padStart(5, "0")}` });
    const drop = await t.book(`Chapitres B ${t.id}`);
    await db.bookChapters.create({ data: { userId: t.userId, bookId: drop.id, total: 8 } });
    await db.$transaction((tx) => dup.mergeBookInto(keep.id, drop.id, tx));
    expect((await db.bookChapters.findUniqueOrThrow({ where: { userId_bookId: { userId: t.userId, bookId: keep.id } } })).total).toBe(8);
  });

  it("les titres suivent la ligne de chapitres reprise", async () => {
    const t = await setup();
    const keep = await t.book(`Titres ${t.id}`, { isbn13: `97855555${t.id.padStart(5, "0")}` });
    const drop = await t.book(`Titres ${t.id}`);
    await db.bookChapters.create({ data: { userId: t.userId, bookId: drop.id, total: 3, titles: '["Prologue","B"]' } });
    await db.$transaction((tx) => dup.mergeBookInto(keep.id, drop.id, tx));
    const row = await db.bookChapters.findUniqueOrThrow({ where: { userId_bookId: { userId: t.userId, bookId: keep.id } } });
    expect(row.titles).toBe('["Prologue","B"]');
  });

  it("si keep a déjà ses chapitres, ses titres sont gardés", async () => {
    const t = await setup();
    const keep = await t.book(`Titres B ${t.id}`, { isbn13: `97866666${t.id.padStart(5, "0")}` });
    const drop = await t.book(`Titres B ${t.id}`);
    await db.bookChapters.create({ data: { userId: t.userId, bookId: keep.id, total: 3, titles: '["Garde"]' } });
    await db.bookChapters.create({ data: { userId: t.userId, bookId: drop.id, total: 9, titles: '["Perdu"]' } });
    await db.$transaction((tx) => dup.mergeBookInto(keep.id, drop.id, tx));
    const rows = await db.bookChapters.findMany({ where: { userId: t.userId } });
    expect(rows.map((r) => r.titles)).toEqual(['["Garde"]']);
  });

  it("mergeDuplicates retient aussi les livres qui n'ont que des chapitres", async () => {
    const t = await setup();
    const a = await t.book(`Seuls chapitres ${t.id}`, { isbn13: `97844444${t.id.padStart(5, "0")}` });
    const b = await t.book(`Seuls chapitres ${t.id}`);
    await db.chapterRead.create({ data: { userId: t.userId, bookId: a.id, chapter: 1 } });
    await db.bookChapters.create({ data: { userId: t.userId, bookId: b.id, total: 9 } });
    expect(await dup.mergeDuplicates(t.userId)).toBe(1);
    expect(await db.bookChapters.count({ where: { bookId: a.id } })).toBe(1);
  });
});
