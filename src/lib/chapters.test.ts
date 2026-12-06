/** Chapitres: calculs purs, puis écritures sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyBulk,
  chapterPercent,
  chapterTitle,
  compactWindow,
  nextUnread,
  parseTitles,
  progressFromChapters,
  rowLabel,
  serializeTitles,
  titlesForTotal,
  visibleReadCount,
} from "./chaptersCore";
import { chapterReadInput, chaptersTitlesInput, chaptersTotalInput, noteInput, notePatch } from "./schemas";

describe("chapterPercent", () => {
  it.each([
    [0, 20, 0],
    [1, 20, 5],
    [1, 3, 33],
    [3, 3, 100],
  ])("%i/%i -> %i %%", (read, total, expected) => expect(chapterPercent(read, total)).toBe(expected));
});

describe("progressFromChapters (ne fait que monter)", () => {
  it("la saisie manuelle plus haute n'est pas touchée", () => expect(progressFromChapters(40, 1, 20)).toBeNull());
  it("monte depuis 0", () => expect(progressFromChapters(0, 5, 20)).toBe(25));
  it("pas de hausse: null", () => expect(progressFromChapters(25, 5, 20)).toBeNull());
  it("tout lu: 100", () => expect(progressFromChapters(25, 20, 20)).toBe(100));
});

describe("visibleReadCount", () => {
  it("ne compte que 1..N", () => expect(visibleReadCount([1, 2, 25], 20)).toBe(2));
});

describe("nextUnread", () => {
  it("premier trou", () => expect(nextUnread([1, 2, 4], 5)).toBe(3));
  it("tout lu: null", () => expect(nextUnread([1, 2, 3], 3)).toBeNull());
});

describe("compactWindow", () => {
  it("commence au premier non lu, au plus 8 carrés", () => {
    expect(compactWindow([1, 2, 3], 20)).toEqual({ chapters: [4, 5, 6, 7, 8, 9, 10, 11], hasMore: true });
  });
  it("sans reste: pas de «…»", () => expect(compactWindow([1], 3)).toEqual({ chapters: [2, 3], hasMore: false }));
  it("tout lu: aucun carré", () => expect(compactWindow([1, 2], 2)).toEqual({ chapters: [], hasMore: false }));
});

describe("titres", () => {
  it("chapterTitle: titre personnalisé, sinon «Chapitre n»", () => {
    expect(chapterTitle(["Prologue", "", "  "], 1)).toBe("Prologue");
    expect(chapterTitle(["Prologue", "", "  "], 2)).toBe("Chapitre 2");
    expect(chapterTitle(["Prologue"], 3)).toBe("Chapitre 3");
    expect(chapterTitle(undefined, 4)).toBe("Chapitre 4");
  });
  it("parseTitles est tolérant", () => {
    expect(parseTitles('["A"," B ",""]')).toEqual(["A", "B", ""]);
    for (const bad of ["pas du json", '{"a":1}', "42", null, undefined, 12]) expect(parseTitles(bad)).toEqual([]);
    expect(parseTitles('["A",3,null]')).toEqual(["A", "", ""]);
  });
  it("parseTitles plafonne chaque titre à 80 caractères et limite la longueur", () => {
    expect(parseTitles(JSON.stringify(["x".repeat(120)]))[0]).toHaveLength(80);
    expect(parseTitles('["a","b","c"]', 2)).toEqual(["a", "b"]);
  });
  it("titlesForTotal: longueur exactement N", () => {
    expect(titlesForTotal('["A","B","C"]', 2)).toEqual(["A", "B"]);
    expect(titlesForTotal('["A"]', 3)).toEqual(["A", "", ""]);
    expect(titlesForTotal("n'importe quoi", 2)).toEqual(["", ""]);
    expect(titlesForTotal('["A"]', null)).toEqual([]);
  });
  it("serializeTitles: sans vides de fin, null s'il n'y a rien", () => {
    expect(serializeTitles(["A", "", "B", "", ""])).toBe('["A","","B"]');
    expect(serializeTitles(["", " "])).toBeNull();
  });
  it("applyBulk: un nombre ajoute des chapitres, une liste remplit les titres", () => {
    expect(applyBulk(["A"], "3")).toEqual(["A", "", "", ""]);
    expect(applyBulk([], "500")).toHaveLength(200);
    expect(applyBulk(["", "", "", "Fin"], "Prologue\r\nChapitre 1\nChapitre 2")).toEqual(["Prologue", "Chapitre 1", "Chapitre 2", "Fin"]);
    expect(applyBulk(["A"], "   ")).toEqual(["A"]);
  });
  it("rowLabel", () => expect(rowLabel("Prologue", false, 2, 0)).toBe("Prologue, non lu, 2 notes"));
  it("chaptersTitlesInput: au plus 200 titres de 80 caractères", () => {
    const ref = "isbn_9780441013593";
    expect(chaptersTitlesInput.safeParse({ ref, titles: ["a", ""] }).success).toBe(true);
    expect(chaptersTitlesInput.safeParse({ ref, titles: ["x".repeat(81)] }).success).toBe(false);
    expect(chaptersTitlesInput.safeParse({ ref, titles: Array(201).fill("a") }).success).toBe(false);
    expect(chaptersTitlesInput.safeParse({ ref, titles: "a" }).success).toBe(false);
  });
});

describe("schémas", () => {
  const ref = "isbn_9780441013593";
  it("noteInput accepte chapter 1 et 200, absent ou null", () => {
    expect(noteInput.safeParse({ ref, content: "x", chapter: 1 }).success).toBe(true);
    expect(noteInput.safeParse({ ref, content: "x", chapter: 200 }).success).toBe(true);
    expect(noteInput.safeParse({ ref, content: "x" }).success).toBe(true);
    expect(noteInput.safeParse({ ref, content: "x", chapter: null }).success).toBe(true);
  });
  it.each([0, 201, 2.5])("noteInput refuse chapter %s", (chapter) => {
    expect(noteInput.safeParse({ ref, content: "x", chapter }).success).toBe(false);
  });
  it("notePatch accepte null (détacher) et refuse 0", () => {
    expect(notePatch.safeParse({ chapter: null }).success).toBe(true);
    expect(notePatch.safeParse({ chapter: 0 }).success).toBe(false);
  });
  it("chaptersTotalInput: 1..200 ou null", () => {
    expect(chaptersTotalInput.safeParse({ ref, total: 200 }).success).toBe(true);
    expect(chaptersTotalInput.safeParse({ ref, total: null }).success).toBe(true);
    for (const total of [0, 201, 1.5]) expect(chaptersTotalInput.safeParse({ ref, total }).success).toBe(false);
  });
  it("chapterReadInput exige un booléen et un chapitre 1..200", () => {
    expect(chapterReadInput.safeParse({ ref, chapter: 3, read: true }).success).toBe(true);
    expect(chapterReadInput.safeParse({ ref, chapter: 201, read: true }).success).toBe(false);
    expect(chapterReadInput.safeParse({ ref, chapter: 3, read: "oui" }).success).toBe(false);
  });
});

// Base jetable (même modèle que duplicateBooks.test.ts).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-chapters-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
let ch: typeof import("./chapters");
let notes: typeof import("./notes");
let lib: typeof import("./library");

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
  ch = await import("./chapters");
  notes = await import("./notes");
  lib = await import("./library");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
async function setup(pageCount?: number) {
  const id = String(++n);
  const user = await db.user.create({ data: { email: `ch${id}@test.local`, passwordHash: "x" } });
  const book = await db.book.create({ data: { title: `Livre ${id}`, authors: '["A"]', pageCount } });
  return { userId: user.id, bookId: book.id };
}

describe("setChapterTitles", () => {
  it("exige un nombre de chapitres", async () => {
    const t = await setup();
    await expect(ch.setChapterTitles(t.userId, t.bookId, ["A"])).rejects.toThrow();
  });

  it("enregistre, renvoie N titres et refuse trop long ou trop nombreux", async () => {
    const t = await setup();
    await ch.setChapterTotal(t.userId, t.bookId, 3);
    const s = await ch.setChapterTitles(t.userId, t.bookId, ["Prologue", "", "Fin"]);
    expect(s.titles).toEqual(["Prologue", "", "Fin"]);
    await expect(ch.setChapterTitles(t.userId, t.bookId, ["x".repeat(81)])).rejects.toThrow();
    await expect(ch.setChapterTitles(t.userId, t.bookId, Array(201).fill("a"))).rejects.toThrow();
    expect((await ch.getChapterState(t.userId, t.bookId)).titles).toEqual(["Prologue", "", "Fin"]);
  });

  it("réduire N conserve les titres en base; les ré-augmenter les réaffiche", async () => {
    const t = await setup();
    await ch.setChapterTotal(t.userId, t.bookId, 3);
    await ch.setChapterTitles(t.userId, t.bookId, ["A", "B", "C"]);
    expect((await ch.setChapterTotal(t.userId, t.bookId, 1)).titles).toEqual(["A"]);
    const row = await db.bookChapters.findUniqueOrThrow({ where: { userId_bookId: { userId: t.userId, bookId: t.bookId } } });
    expect(JSON.parse(row.titles ?? "[]")).toEqual(["A", "B", "C"]);
    // L'éditeur renvoie N titres: ceux au-delà restent gardés.
    expect((await ch.setChapterTitles(t.userId, t.bookId, ["A2"])).titles).toEqual(["A2"]);
    expect((await ch.setChapterTotal(t.userId, t.bookId, 3)).titles).toEqual(["A2", "B", "C"]);
  });

  it("une valeur invalide en base donne aucun titre", async () => {
    const t = await setup();
    await ch.setChapterTotal(t.userId, t.bookId, 2);
    await db.bookChapters.updateMany({ where: { userId: t.userId, bookId: t.bookId }, data: { titles: "{pas du json" } });
    expect((await ch.getChapterState(t.userId, t.bookId)).titles).toEqual(["", ""]);
  });

  it("ne touche que l'utilisateur concerné", async () => {
    const a = await setup();
    const other = await db.user.create({ data: { email: `ch-other${a.userId}@test.local`, passwordHash: "x" } });
    await ch.setChapterTotal(a.userId, a.bookId, 2);
    await ch.setChapterTotal(other.id, a.bookId, 2);
    await ch.setChapterTitles(a.userId, a.bookId, ["Mien", ""]);
    expect((await ch.getChapterState(other.id, a.bookId)).titles).toEqual(["", ""]);
  });
});

describe("setChapterTotal", () => {
  it("refuse 0, 201 et 1.5", async () => {
    const t = await setup();
    for (const total of [0, 201, 1.5]) await expect(ch.setChapterTotal(t.userId, t.bookId, total)).rejects.toThrow();
    expect((await ch.getChapterState(t.userId, t.bookId)).total).toBeNull();
  });

  it("null supprime la ligne", async () => {
    const t = await setup();
    expect((await ch.setChapterTotal(t.userId, t.bookId, 10)).total).toBe(10);
    expect((await ch.setChapterTotal(t.userId, t.bookId, null)).total).toBeNull();
    expect(await db.bookChapters.count({ where: { userId: t.userId, bookId: t.bookId } })).toBe(0);
  });

  it("réduire N de 3 à 1 conserve les chapitres lus et les notes des chapitres 2 et 3", async () => {
    const t = await setup();
    await ch.setChapterTotal(t.userId, t.bookId, 3);
    await ch.setChapterRead(t.userId, t.bookId, 2, true);
    await ch.setChapterRead(t.userId, t.bookId, 3, true);
    await notes.createNote(t.userId, t.bookId, { content: "n2", isQuote: false, chapter: 2 });
    await notes.createNote(t.userId, t.bookId, { content: "n3", isQuote: false, chapter: 3 });
    const state = await ch.setChapterTotal(t.userId, t.bookId, 1);
    expect(state.total).toBe(1);
    expect(state.read).toEqual([2, 3]);
    expect(state.noteCounts).toEqual({ 2: 1, 3: 1 });
    expect(await db.readingNote.count({ where: { userId: t.userId, bookId: t.bookId } })).toBe(2);
  });
});

describe("setChapterRead", () => {
  it("marquer deux fois = une seule ligne, readAt inchangé", async () => {
    const t = await setup();
    await ch.setChapterRead(t.userId, t.bookId, 2, true);
    const first = await db.chapterRead.findFirstOrThrow({ where: { userId: t.userId, bookId: t.bookId } });
    await new Promise((r) => setTimeout(r, 15));
    await ch.setChapterRead(t.userId, t.bookId, 2, true);
    const rows = await db.chapterRead.findMany({ where: { userId: t.userId, bookId: t.bookId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].readAt.getTime()).toBe(first.readAt.getTime());
  });

  it("démarquer un chapitre non lu ne plante pas", async () => {
    const t = await setup();
    const r = await ch.setChapterRead(t.userId, t.bookId, 5, false);
    expect(r.state.read).toEqual([]);
    expect(r.percent).toBeNull();
  });

  it("rejette un numéro hors 1..200", async () => {
    const t = await setup();
    await expect(ch.setChapterRead(t.userId, t.bookId, 0, true)).rejects.toThrow();
    await expect(ch.setChapterRead(t.userId, t.bookId, 201, true)).rejects.toThrow();
  });

  it("calcule le pourcentage sans jamais baisser la progression", async () => {
    const t = await setup(200);
    await ch.setChapterTotal(t.userId, t.bookId, 20);
    expect((await ch.setChapterRead(t.userId, t.bookId, 1, true)).percent).toBe(5); // pas de progression: 0 -> 5
    await lib.setProgress(t.userId, t.bookId, { percent: 40 });
    expect((await ch.setChapterRead(t.userId, t.bookId, 2, true)).percent).toBeNull(); // 10 % < 40 %
    expect((await ch.setChapterRead(t.userId, t.bookId, 2, false)).percent).toBeNull(); // jamais de baisse
  });

  it("ne touche pas à la progression d'un livre déjà terminé, ni sans nombre de chapitres", async () => {
    const t = await setup();
    expect((await ch.setChapterRead(t.userId, t.bookId, 1, true)).percent).toBeNull(); // N inconnu
    await ch.setChapterTotal(t.userId, t.bookId, 2);
    await lib.setStatus(t.userId, t.bookId, "read");
    expect((await ch.setChapterRead(t.userId, t.bookId, 1, true)).percent).toBeNull();
  });

  it("les chapitres lus au-delà de N ne comptent pas dans le pourcentage", async () => {
    const t = await setup();
    await ch.setChapterTotal(t.userId, t.bookId, 4);
    await ch.setChapterRead(t.userId, t.bookId, 9, true);
    expect((await ch.setChapterRead(t.userId, t.bookId, 1, true)).percent).toBe(25);
  });
});

describe("notes avec chapitre", () => {
  it("rejouer le même clientId ne crée qu'une note, chapitre conservé", async () => {
    const t = await setup();
    const data = { content: "idem", isQuote: false, chapter: 4, clientId: `client-${t.bookId}` };
    await notes.createNote(t.userId, t.bookId, data);
    await notes.createNote(t.userId, t.bookId, data);
    const all = await notes.listNotes(t.userId, t.bookId);
    expect(all).toHaveLength(1);
    expect(all[0].chapter).toBe(4);
  });

  it("updateNote avec chapter: null détache la note", async () => {
    const t = await setup();
    const note = await notes.createNote(t.userId, t.bookId, { content: "x", isQuote: false, chapter: 2 });
    await notes.updateNote(t.userId, note.id, { chapter: null });
    expect((await notes.listNotes(t.userId, t.bookId))[0].chapter).toBeNull();
  });
});

describe("listCurrentReadings", () => {
  it("ne liste que les lectures en cours, la plus récente d'abord, avec chapitres et notes", async () => {
    const t = await setup();
    const other = await db.book.create({ data: { title: "Autre", authors: '["B"]' } });
    const third = await db.book.create({ data: { title: "Pas en cours", authors: '["C"]' } });
    await lib.setStatus(t.userId, t.bookId, "reading");
    await lib.setStatus(t.userId, other.id, "reading");
    await lib.setStatus(t.userId, third.id, "to-read");
    await new Promise((r) => setTimeout(r, 15));
    await lib.setProgress(t.userId, other.id, { percent: 10 });
    await ch.setChapterTotal(t.userId, other.id, 5);
    await ch.setChapterRead(t.userId, other.id, 1, true);
    await notes.createNote(t.userId, other.id, { content: "c", isQuote: false, chapter: 1 });

    const { items, totalCount } = await ch.listCurrentReadings(t.userId, 1);
    expect(totalCount).toBe(2);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ bookId: other.id, percent: 10, title: "Autre" });
    expect(items[0].chapters).toEqual({ total: 5, titles: ["", "", "", "", ""], read: [1], noteCounts: { 1: 1 } });
    expect(items[0].notes).toHaveLength(1);
  });

  it("aucune lecture: liste vide", async () => {
    const t = await setup();
    expect(await ch.listCurrentReadings(t.userId)).toEqual({ items: [], totalCount: 0 });
  });
});
