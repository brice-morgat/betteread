/** Objectifs de lecture sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-goals-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
let g: typeof import("./goalsDb");
let goals: typeof import("./goals");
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
  g = await import("./goalsDb");
  goals = await import("./goals");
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
  const user = await db.user.create({ data: { email: `goal${id}@test.local`, passwordHash: "x" } });
  const book = (title = `Livre ${id}-${++n}`) =>
    db.book.create({ data: { title, authors: JSON.stringify([`Auteur ${id}-${n}`]) } });
  /** Livre sur l'étagère « lu » avec une date de fin donnée. */
  const read = async (finishedAt: Date | null, userId = user.id) => {
    const b = await book();
    await lib.setStatus(userId, b.id, "read");
    await db.readingProgress.update({ where: { userId_bookId: { userId, bookId: b.id } }, data: { finishedAt } });
    return b;
  };
  return { userId: user.id, book, read };
}

const D = (iso: string) => new Date(iso);

describe("setGoal / deleteGoal", () => {
  it("crée, modifie sans doublon, une ligne par année", async () => {
    const t = await setup();
    await g.setGoal(t.userId, { year: 2026, target: 10 });
    await g.setGoal(t.userId, { year: 2026, target: 20 });
    expect(await db.readingGoal.count({ where: { userId: t.userId } })).toBe(1);
    expect(await g.getGoal(t.userId, 2026)).toEqual({ year: 2026, target: 20 });
    await g.setGoal(t.userId, { year: 2027, target: 5 });
    expect(await db.readingGoal.count({ where: { userId: t.userId } })).toBe(2);
  });

  it("refuse une cible ou une année invalide sans rien écrire", async () => {
    const t = await setup();
    await expect(g.setGoal(t.userId, { year: 2026, target: 0 })).rejects.toThrow();
    await expect(g.setGoal(t.userId, { year: goals.currentYear() + 2, target: 5 })).rejects.toThrow();
    await expect(g.setGoal(t.userId, { year: goals.currentYear() + 1, target: 5 })).resolves.toBeUndefined();
    expect(await db.readingGoal.count({ where: { userId: t.userId } })).toBe(1);
  });

  it("deleteGoal est idempotent et isolé par utilisateur", async () => {
    const a = await setup();
    const b = await setup();
    await g.setGoal(a.userId, { year: 2026, target: 10 });
    await g.setGoal(b.userId, { year: 2026, target: 7 });
    await g.deleteGoal(a.userId, 2026);
    await g.deleteGoal(a.userId, 2026);
    await g.deleteGoal(a.userId, 1999);
    expect(await g.getGoal(a.userId, 2026)).toBeNull();
    expect(await g.getGoal(b.userId, 2026)).toEqual({ year: 2026, target: 7 });
  });

  it("supprimer l'utilisateur supprime ses objectifs", async () => {
    const t = await setup();
    await g.setGoal(t.userId, { year: 2026, target: 10 });
    await db.user.delete({ where: { id: t.userId } });
    expect(await db.readingGoal.count({ where: { userId: t.userId } })).toBe(0);
  });
});

describe("comptage", () => {
  const now = D("2027-07-02T12:00:00Z");

  it("n'ajoute que les livres lus de l'année, signale ceux sans date", async () => {
    const t = await setup();
    await t.read(D("2027-02-01T00:00:00Z"));
    await t.read(D("2026-02-01T00:00:00Z")); // année précédente
    await t.read(null);
    const reading = await t.book();
    await lib.setStatus(t.userId, reading.id, "reading");
    await db.readingProgress.update({
      where: { userId_bookId: { userId: t.userId, bookId: reading.id } },
      data: { finishedAt: D("2027-03-01T00:00:00Z") }, // donnée incohérente
    });
    const toRead = await t.book();
    await lib.setStatus(t.userId, toRead.id, "to-read");

    expect(await g.readCountsForYear(t.userId, 2027)).toEqual({ counted: 1, undated: 1 });
    expect(await g.readCountsForYear(t.userId, 2026)).toEqual({ counted: 1, undated: 1 });
  });

  it("un livre dans « lu » et une liste personnalisée compte une fois", async () => {
    const t = await setup();
    const b = await t.read(D("2027-02-01T00:00:00Z"));
    const shelf = await db.shelf.create({ data: { userId: t.userId, kind: "custom", name: "Favoris" } });
    await db.shelfItem.create({ data: { shelfId: shelf.id, bookId: b.id } });
    expect((await g.readCountsForYear(t.userId, 2027)).counted).toBe(1);
  });

  it("deux utilisateurs ne se voient pas", async () => {
    const a = await setup();
    const b = await setup();
    await a.read(D("2027-02-01T00:00:00Z"));
    await g.setGoal(a.userId, { year: 2027, target: 5 });
    await g.setGoal(b.userId, { year: 2027, target: 5 });
    expect((await g.getGoalProgress(a.userId, 2027, now))?.read).toBe(1);
    expect((await g.getGoalProgress(b.userId, 2027, now))?.read).toBe(0);
  });

  it("relecture: absent pendant la relecture, recompté dans la nouvelle année seulement", async () => {
    const t = await setup();
    const b = await t.read(D("2026-05-01T00:00:00Z"));
    await lib.setStatus(t.userId, b.id, "reading");
    expect(await g.readCountsForYear(t.userId, 2026)).toEqual({ counted: 0, undated: 0 });
    await lib.setStatus(t.userId, b.id, "read");
    await db.readingProgress.update({
      where: { userId_bookId: { userId: t.userId, bookId: b.id } },
      data: { finishedAt: D("2027-01-10T00:00:00Z") },
    });
    expect((await g.readCountsForYear(t.userId, 2027)).counted).toBe(1);
    expect((await g.readCountsForYear(t.userId, 2026)).counted).toBe(0);
  });

  it("setStatus(read) compte dans l'année en cours", async () => {
    const t = await setup();
    const b = await t.book();
    await lib.setStatus(t.userId, b.id, "read");
    expect((await g.readCountsForYear(t.userId, goals.currentYear())).counted).toBe(1);
  });

  it("import Goodreads: avec dateRead compté, sans dateRead signalé", async () => {
    const t = await setup();
    const row = (id: string, dateRead?: Date) => ({
      goodreadsId: `gr-${t.userId}-${id}`,
      title: `Importé ${t.userId} ${id}`,
      authors: [`Auteur import ${id}`],
      rating: null,
      status: "read" as const,
      customShelves: [],
      review: "",
      privateNotes: "",
      dateRead,
    });
    await importer.importGoodreadsRows(t.userId, [row("a", D("2027-04-02T00:00:00Z")), row("b")]);
    expect(await g.readCountsForYear(t.userId, 2027)).toEqual({ counted: 1, undated: 1 });
  });

  it("la progression suit un changement de finishedAt d'une année à l'autre", async () => {
    const t = await setup();
    const b = await t.read(D("2026-06-01T00:00:00Z"));
    await g.setGoal(t.userId, { year: 2027, target: 3 });
    expect((await g.getGoalProgress(t.userId, 2027, now))?.read).toBe(0);
    await db.readingProgress.update({
      where: { userId_bookId: { userId: t.userId, bookId: b.id } },
      data: { finishedAt: D("2027-06-01T00:00:00Z") },
    });
    expect((await g.getGoalProgress(t.userId, 2027, now))?.read).toBe(1);
  });

  it("getGoalProgress: null sans objectif, 0 lu avec objectif", async () => {
    const t = await setup();
    expect(await g.getGoalProgress(t.userId, 2027, now)).toBeNull();
    await g.setGoal(t.userId, { year: 2027, target: 12 });
    const p = await g.getGoalProgress(t.userId, 2027, now);
    expect([p?.read, p?.percent]).toEqual([0, 0]);
  });
});
