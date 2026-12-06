import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getBookById: vi.fn(),
  findBook: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("./db", () => ({ db: { externalRef: { findMany: mocks.findMany } } }));
vi.mock("./library", () => ({ findBook: mocks.findBook }));
vi.mock("./enrich", () => ({ enrichWithStored: async (b: unknown) => b }));
vi.mock("./providers/aggregate", () => ({ getBookById: mocks.getBookById }));

import { loadBook } from "./bookFallback";
import { ProviderUnavailableError } from "./providers/http";

const stored = {
  id: "c1",
  title: "Morsures",
  authors: '["Maxime Chattam"]',
  isbn13: "9782226470102",
  coverUrl: null,
  description: "Résumé en base",
  pageCount: 480,
  publishedYear: 2026,
};

beforeEach(() => {
  mocks.findMany.mockResolvedValue([{ provider: "goodreads", externalId: "1", rating: 4.1, ratingsCount: 3 }]);
});
afterEach(() => vi.resetAllMocks());

describe("loadBook", () => {
  it("affiche le livre en base quand les fournisseurs sont en panne", async () => {
    mocks.getBookById.mockRejectedValue(new ProviderUnavailableError());
    mocks.findBook.mockResolvedValue(stored);
    const book = await loadBook("isbn_9782226470102");
    expect(book).toMatchObject({
      id: "isbn_9782226470102",
      title: "Morsures",
      authors: ["Maxime Chattam"],
      description: "Résumé en base",
      ratings: { goodreads: { rating: 4.1, count: 3 } },
    });
  });

  it("affiche aussi le livre en base quand les fournisseurs ne le connaissent pas", async () => {
    mocks.getBookById.mockResolvedValue(null);
    mocks.findBook.mockResolvedValue(stored);
    await expect(loadBook("ol_OL1W")).resolves.toMatchObject({ title: "Morsures" });
  });

  it("signale la panne pour un livre jamais enregistré", async () => {
    mocks.getBookById.mockRejectedValue(new ProviderUnavailableError());
    mocks.findBook.mockResolvedValue(null);
    await expect(loadBook("ol_OL1W")).rejects.toThrow(ProviderUnavailableError);
  });

  it("renvoie null seulement quand le livre n'existe nulle part", async () => {
    mocks.getBookById.mockResolvedValue(null);
    mocks.findBook.mockResolvedValue(null);
    await expect(loadBook("ol_OL1W")).resolves.toBeNull();
  });
});
