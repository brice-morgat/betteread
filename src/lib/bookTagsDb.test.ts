/** Étiquettes personnelles (BookTag) sur une base SQLite jetable rejouant les migrations. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-tags-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
let tags: typeof import("./bookTags");
let dup: typeof import("./duplicateBooks");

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
  tags = await import("./bookTags");
  dup = await import("./duplicateBooks");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
async function setup() {
  const id = String(++n);
  const [a, b] = await Promise.all(
    ["a", "b"].map((x) => db.user.create({ data: { email: `${x}${id}@test.fr`, passwordHash: "x" } })),
  );
  const book = await db.book.create({ data: { title: `Livre ${id}`, authors: JSON.stringify(["Auteur"]) } });
  return { a: a!.id, b: b!.id, book: book.id };
}

describe("BookTag", () => {
  it("ajoute de façon idempotente et liste dans l'ordre d'ajout", async () => {
    const t = await setup();
    await tags.addTag(t.a, t.book, "slow-burn");
    await tags.addTag(t.a, t.book, "slow-burn");
    await tags.addTag(t.a, t.book, "heist");
    expect(await tags.listTags(t.a, t.book)).toEqual(["slow-burn", "heist"]);
    expect(await db.bookTag.count({ where: { userId: t.a, bookId: t.book } })).toBe(2);
  });

  it("la contrainte d'unicité de la base refuse un doublon direct", async () => {
    const t = await setup();
    await db.bookTag.create({ data: { userId: t.a, bookId: t.book, slug: "heist" } });
    await expect(db.bookTag.create({ data: { userId: t.a, bookId: t.book, slug: "heist" } })).rejects.toThrow();
  });

  it("rejette un slug hors catalogue sans rien écrire", async () => {
    const t = await setup();
    await expect(tags.addTag(t.a, t.book, "inconnu")).rejects.toThrow("Trope inconnu");
    await expect(tags.addTag(t.a, t.book, "")).rejects.toThrow();
    expect(await db.bookTag.count({ where: { bookId: t.book } })).toBe(0);
  });

  it("isole les utilisateurs: ajout, lecture et retrait", async () => {
    const t = await setup();
    await tags.addTag(t.a, t.book, "found-family");
    await tags.addTag(t.b, t.book, "found-family");
    await tags.addTag(t.b, t.book, "revenge");
    expect(await tags.listTags(t.a, t.book)).toEqual(["found-family"]);
    await tags.removeTag(t.a, t.book, "revenge"); // a n'a pas ce trope: rien ne bouge chez b
    await tags.removeTag(t.a, t.book, "found-family");
    expect(await tags.listTags(t.a, t.book)).toEqual([]);
    expect(await tags.listTags(t.b, t.book)).toEqual(["found-family", "revenge"]);
  });

  it("retirer une étiquette absente n'est pas une erreur", async () => {
    const t = await setup();
    await expect(tags.removeTag(t.a, t.book, "heist")).resolves.toBeUndefined();
  });

  it("plafonne le nombre d'étiquettes par livre", async () => {
    const t = await setup();
    const { TROPES } = await import("../data/tropes");
    for (const tr of TROPES.slice(0, tags.MAX_TAGS_PER_BOOK)) await tags.addTag(t.a, t.book, tr.slug);
    await expect(tags.addTag(t.a, t.book, TROPES[tags.MAX_TAGS_PER_BOOK]!.slug)).rejects.toThrow();
    // Déjà présent: toujours idempotent même au plafond.
    await expect(tags.addTag(t.a, t.book, TROPES[0]!.slug)).resolves.toBeUndefined();
  });

  it("supprime en cascade avec le livre puis avec l'utilisateur", async () => {
    const t = await setup();
    const other = await db.book.create({ data: { title: "Autre", authors: "[]" } });
    await tags.addTag(t.a, t.book, "heist");
    await tags.addTag(t.a, other.id, "heist");
    await db.book.delete({ where: { id: t.book } });
    expect(await db.bookTag.count({ where: { userId: t.a } })).toBe(1);
    await db.user.delete({ where: { id: t.a } });
    expect(await db.bookTag.count({ where: { bookId: other.id } })).toBe(0);
  });

  it("la fusion de doublons déplace les étiquettes sans violer l'unicité", async () => {
    const t = await setup();
    const drop = await db.book.create({ data: { title: "Doublon", authors: "[]" } });
    await tags.addTag(t.a, t.book, "heist");
    await tags.addTag(t.a, drop.id, "heist"); // déjà sur le livre gardé
    await tags.addTag(t.a, drop.id, "revenge");
    await tags.addTag(t.b, drop.id, "heist");
    await dup.mergeBookInto(t.book, drop.id);
    expect(await tags.listTags(t.a, t.book)).toEqual(expect.arrayContaining(["heist", "revenge"]));
    expect(await tags.listTags(t.a, t.book)).toHaveLength(2);
    expect(await tags.listTags(t.b, t.book)).toEqual(["heist"]);
  });
});

describe("tagInput (zod)", () => {
  it("accepte add/remove et rejette le reste", async () => {
    const { tagInput } = tags;
    expect(tagInput.safeParse({ action: "add", ref: "isbn_9782070360024", slug: "heist" }).success).toBe(true);
    expect(tagInput.safeParse({ action: "remove", ref: "ol_OL1W", slug: "heist" }).success).toBe(true);
    expect(tagInput.safeParse({ action: "toggle", ref: "ol_OL1W", slug: "heist" }).success).toBe(false);
    expect(tagInput.safeParse({ action: "add", ref: "x", slug: "heist" }).success).toBe(false);
    expect(tagInput.safeParse({ action: "add", ref: "ol_OL1W", slug: "" }).success).toBe(false);
    expect(tagInput.safeParse(null).success).toBe(false);
  });
});
