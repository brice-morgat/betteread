import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ update: vi.fn(), getBookById: vi.fn(), resolveBook: vi.fn() }));
vi.mock("./db", () => ({ db: { book: { update: mocks.update } } }));
vi.mock("./providers/aggregate", () => ({ getBookById: mocks.getBookById, resolveBook: mocks.resolveBook }));

import { healCovers } from "./coverHeal";

const guessed = "https://covers.openlibrary.org/b/isbn/9791041928736-L.jpg?default=false";
const base = { id: "b1", title: "Le Comte", authors: '["Dumas"]', isbn13: "9791041928736" };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("healCovers", () => {
  it("remplace une couverture devinée qui répond 404 par celle des fournisseurs", async () => {
    mocks.getBookById.mockResolvedValue({ coverUrl: "https://books.google.com/x.jpg" });
    const healed = await healCovers([{ ...base, coverUrl: guessed }]);
    expect(healed.get("b1")).toBe("https://books.google.com/x.jpg");
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { coverUrl: "https://books.google.com/x.jpg" } });
  });

  it("cherche par titre quand il n'y a ni couverture ni ISBN", async () => {
    mocks.resolveBook.mockResolvedValue({ coverUrl: "https://books.google.com/y.jpg" });
    const healed = await healCovers([{ ...base, isbn13: null, coverUrl: null }]);
    expect(healed.get("b1")).toBe("https://books.google.com/y.jpg");
    expect(mocks.getBookById).not.toHaveBeenCalled();
  });

  it("laisse intacte une couverture qui se charge", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    const healed = await healCovers([{ ...base, coverUrl: guessed }]);
    expect(healed.size).toBe(0);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("ne lève pas si les fournisseurs sont en panne", async () => {
    mocks.getBookById.mockRejectedValue(new Error("panne"));
    mocks.resolveBook.mockRejectedValue(new Error("panne"));
    await expect(healCovers([{ ...base, coverUrl: null }])).resolves.toEqual(new Map());
  });
});
