/** Fonctions de liste (description, renommage, retrait, détail) sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-lists-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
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
  lib = await import("./library");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
async function setup() {
  const id = String(++n);
  const user = await db.user.create({ data: { email: `l${id}@test.local`, passwordHash: "x" } });
  const other = await db.user.create({ data: { email: `o${id}@test.local`, passwordHash: "x" } });
  const book = (title: string, author = "Auteur Test") =>
    db.book.create({ data: { title, authors: JSON.stringify([author]), coverUrl: `https://img.test/${title}.jpg` } });
  return { userId: user.id, otherId: other.id, book };
}

describe("updateList", () => {
  it("modifie nom, description et tri; vide la description", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Médiéval", undefined, { description: " Châteaux " });
    expect(list.description).toBe("Châteaux");
    const up = await lib.updateList(t.userId, list.id, { name: "  Moyen Âge ", description: "", sort: "title" });
    expect(up).toMatchObject({ name: "Moyen Âge", description: null, sort: "title" });
  });

  it("refuse une liste d'un autre utilisateur", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Privée");
    await expect(lib.updateList(t.otherId, list.id, { name: "Volée" })).rejects.toThrow("Liste introuvable");
    await expect(lib.deleteList(t.otherId, list.id)).rejects.toThrow("Liste introuvable");
    expect(await lib.getList(t.otherId, list.id)).toBeNull();
  });

  it("refuse de renommer une liste Goodreads mais autorise la description", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Favoris GR", undefined, { source: "goodreads" });
    await expect(lib.updateList(t.userId, list.id, { name: "Autre" })).rejects.toThrow("vient de Goodreads");
    const same = await lib.updateList(t.userId, list.id, { name: "Favoris GR", description: "Note" });
    expect(same).toMatchObject({ name: "Favoris GR", description: "Note" });
  });

  it("marque une liste locale existante comme Goodreads à l'import", async () => {
    const t = await setup();
    await lib.createList(t.userId, "Ancienne");
    const again = await lib.createList(t.userId, "Ancienne", undefined, { source: "goodreads" });
    expect(again.source).toBe("goodreads");
  });

  it("description au-delà de 500 caractères refusée", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Longue");
    await expect(lib.updateList(t.userId, list.id, { description: "x".repeat(501) })).rejects.toThrow("500");
    await expect(lib.updateList(t.userId, list.id, { description: "x".repeat(500) })).resolves.toBeTruthy();
    await expect(lib.createList(t.userId, "Longue 2", undefined, { description: "x".repeat(501) })).rejects.toThrow("500");
  });

  it("nom en doublon refusé; nom réservé suffixé; nom vide ou trop long refusé", async () => {
    const t = await setup();
    await lib.createList(t.userId, "Été");
    const b = await lib.createList(t.userId, "Hiver");
    await expect(lib.updateList(t.userId, b.id, { name: "Été" })).rejects.toThrow("Une liste porte déjà ce nom.");
    const res = await lib.updateList(t.userId, b.id, { name: "Lus" });
    expect(res.name).toBe("Lus (liste)");
    await expect(lib.updateList(t.userId, b.id, { name: "  " })).rejects.toThrow();
    await expect(lib.updateList(t.userId, b.id, { name: "x".repeat(61) })).rejects.toThrow();
    // Un autre utilisateur peut réutiliser le même nom.
    await expect(lib.createList(t.otherId, "Été")).resolves.toBeTruthy();
  });

  it("tri inconnu refusé", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Tri");
    await expect(lib.updateList(t.userId, list.id, { sort: "manual" as never })).rejects.toThrow();
  });
});

describe("getList / listOverview / retrait", () => {
  it("trie selon le réglage, donne le statut et ne mélange pas les utilisateurs", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Classiques");
    const dune = await t.book("Dune", "Frank Herbert");
    const etr = await t.book("L'Étranger", "Albert Camus");
    const germ = await t.book("Germinal", "Émile Zola");
    for (const b of [dune, etr, germ]) await lib.addToList(t.userId, list.id, b.id);
    await lib.setStatus(t.userId, etr.id, "read");
    await lib.updateList(t.userId, list.id, { sort: "title" });

    const got = await lib.getList(t.userId, list.id);
    expect(got!.books.map((b) => b.book.title)).toEqual(["Dune", "L'Étranger", "Germinal"]);
    expect(got!.books.map((b) => b.status)).toEqual([null, "read", null]);

    // L'autre utilisateur lit « Dune » mais son statut n'apparaît pas chez le premier.
    await lib.setStatus(t.otherId, dune.id, "reading");
    expect((await lib.getList(t.userId, list.id))!.books[0].status).toBeNull();
    expect(await lib.listOverview(t.otherId)).toEqual([]);
  });

  it("aperçu: nombre de livres et au plus 4 couvertures", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Gros", undefined, { description: "Beaucoup" });
    for (let i = 0; i < 6; i++) await lib.addToList(t.userId, list.id, (await t.book(`Livre ${i}`)).id);
    const [o] = await lib.listOverview(t.userId);
    expect(o).toMatchObject({ name: "Gros", description: "Beaucoup", count: 6, source: "local" });
    expect(o.books).toHaveLength(4);
  });

  it("retrait: seulement dans sa propre liste, le livre reste en bibliothèque", async () => {
    const t = await setup();
    const list = await lib.createList(t.userId, "Retrait");
    const b = await t.book("À retirer");
    await lib.addToList(t.userId, list.id, b.id);
    await expect(lib.removeFromList(t.otherId, list.id, b.id)).rejects.toThrow("Liste introuvable");
    expect((await lib.getList(t.userId, list.id))!.books).toHaveLength(1);
    await lib.removeFromList(t.userId, list.id, b.id);
    expect((await lib.getList(t.userId, list.id))!.books).toHaveLength(0);
    expect(await db.book.findUnique({ where: { id: b.id } })).not.toBeNull();
  });
});
