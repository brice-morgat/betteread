/** Rapprochement catalogue d'un livre créé sans ISBN (import Goodreads), sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MergedBook } from "./providers/types";

const resolveBook = vi.fn<(title: string, authors: string[], opts?: unknown) => Promise<MergedBook | null>>();
vi.mock("./providers/aggregate", () => ({ resolveBook }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-enrich-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("./db").db;
let enrich: typeof import("./bookEnrich");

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
  enrich = await import("./bookEnrich");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

afterEach(() => resolveBook.mockReset());

let n = 0;
const bareBook = (title: string, authors: string[] = ["Alex Michaelides"]) =>
  db.book.create({ data: { title: `${title} ${++n}`, authors: JSON.stringify(authors) } });

const merged = (over: Partial<MergedBook> = {}): MergedBook => {
  const externalId = `gb${++n}`;
  return {
    id: `gb_${externalId}`,
    title: "Peu importe",
    authors: ["Alex Michaelides"],
    ratings: {},
    sources: { googlebooks: { provider: "googlebooks", externalId, title: "Peu importe", authors: [] } },
    ...over,
  };
};

describe("enrichBareBook", () => {
  it("complète ISBN, couverture, résumé et référence quand une correspondance est trouvée", async () => {
    const book = await bareBook("Dans son silence");
    resolveBook.mockResolvedValue(
      merged({ isbn13: "9780000000001", coverUrl: "https://cover", description: "résumé", pageCount: 320, publishedYear: 2020 }),
    );
    await enrich.enrichBareBook(book.id);
    const updated = await db.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.isbn13).toBe("9780000000001");
    expect(updated.coverUrl).toBe("https://cover");
    expect(updated.description).toBe("résumé");
    expect(updated.pageCount).toBe(320);
    const ref = await db.externalRef.findFirst({ where: { bookId: book.id, provider: "googlebooks" } });
    expect(ref?.externalId).toBeTruthy();
  });

  it("ne touche à rien sans correspondance", async () => {
    const book = await bareBook("Introuvable");
    resolveBook.mockResolvedValue(null);
    await enrich.enrichBareBook(book.id);
    const updated = await db.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.isbn13).toBeNull();
    expect(await db.externalRef.count({ where: { bookId: book.id } })).toBe(0);
  });

  it("n'écrase jamais une valeur déjà présente", async () => {
    const book = await db.book.create({
      data: { title: `Déjà complet ${++n}`, authors: JSON.stringify(["Alex Michaelides"]), description: "ma description" },
    });
    resolveBook.mockResolvedValue(merged({ isbn13: "9780000000002", description: "autre résumé" }));
    await enrich.enrichBareBook(book.id);
    const updated = await db.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.description).toBe("ma description");
  });

  it("n'appelle pas le réseau si le livre a déjà un ISBN ou une référence catalogue", async () => {
    const withIsbn = await db.book.create({ data: { title: `Avec isbn ${++n}`, authors: "[]", isbn13: "9780000000003" } });
    await enrich.enrichBareBook(withIsbn.id);
    const withRef = await bareBook("Avec référence");
    await db.externalRef.create({ data: { bookId: withRef.id, provider: "openlibrary", externalId: "ol123" } });
    await enrich.enrichBareBook(withRef.id);
    expect(resolveBook).not.toHaveBeenCalled();
  });

  it("une correspondance dont l'ISBN existe déjà sur un autre livre: la référence est posée sans l'ISBN", async () => {
    const other = await db.book.create({ data: { title: `Autre ${++n}`, authors: "[]", isbn13: "9780000000004" } });
    const book = await bareBook("Doublon ISBN");
    resolveBook.mockResolvedValue(merged({ isbn13: other.isbn13! }));
    await enrich.enrichBareBook(book.id);
    const updated = await db.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.isbn13).toBeNull();
    expect(await db.externalRef.findFirst({ where: { bookId: book.id, provider: "googlebooks" } })).not.toBeNull();
  });

  it("une erreur de fournisseur (panne) ne fait pas échouer l'appel", async () => {
    const { ProviderUnavailableError } = await import("./providers/http");
    const book = await bareBook("Panne fournisseur");
    resolveBook.mockRejectedValue(new ProviderUnavailableError());
    await expect(enrich.enrichBareBook(book.id)).resolves.toBeUndefined();
  });
});
