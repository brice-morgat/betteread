import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProviderBook } from "./types";

vi.mock("@/lib/db", () => ({ db: {} }));
const sources = vi.hoisted(() => ({ resolve: vi.fn(), google: vi.fn(), ol: vi.fn() }));
vi.mock("./aggregate", () => ({ resolveBook: sources.resolve, googleSearchGuarded: sources.google }));
vi.mock("./openlibrary", () => ({ booksWithTrope: sources.ol }));

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "br-themes-"));
  vi.stubEnv("CHARTS_CACHE_DIR", dir);
  vi.resetAllMocks();
  vi.resetModules();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const volume: ProviderBook = {
  provider: "googlebooks", externalId: "exemple", title: "Un faux petit ami", authors: ["Alice"],
  language: "fr", isbn13: "9782226429537", coverUrl: "https://img/1", description: "Une romance fake dating. ".repeat(10),
};

it("retient uniquement les volumes français dont le texte confirme le thème", async () => {
  const { confirmedBooks } = await import("./tropes");
  const books = confirmedBooks([volume, { ...volume, language: "en" }, { ...volume, isbn13: "9780123456789" },
    { ...volume, title: "Autre", description: "Histoire maritime. ".repeat(20) }], "fake-dating");
  expect(books.map((b) => b.id)).toEqual(["isbn_9782226429537"]);
});

it("les pages suivantes gardent les confirmés d'abord puis les volumes français complets, sans répéter la page 1", async () => {
  const { pageBooks, tropePage, tropeRow } = await import("./tropes");
  const other = { ...volume, title: "Autre romance", isbn13: "9782070000001", description: "Une histoire d'amour à Paris. ".repeat(6) };
  expect(pageBooks([other, volume, { ...volume, language: "en", isbn13: "9782070000002" }], "fake-dating").map((b) => b.title))
    .toEqual([volume.title, other.title]);

  sources.resolve.mockResolvedValue(null);
  sources.ol.mockResolvedValue([]);
  sources.google.mockResolvedValueOnce([volume]).mockResolvedValue([volume, other]);
  const first = await tropeRow("fake-dating", "all");
  const second = await tropePage("fake-dating", "all", 2);
  expect(first.map((b) => b.title)).toContain(volume.title);
  expect(second.map((b) => b.title)).toEqual([other.title]);
  const offsets = sources.google.mock.calls.map((c) => (c[2] as { offset: number }).offset);
  expect(Math.max(...offsets)).toBeGreaterThanOrEqual(40);
});

it("conserve les graines et les confirmations Google si Open Library tombe puis sert le cache", async () => {
  const { tropeRow } = await import("./tropes");
  sources.resolve.mockImplementation(async (title: string, authors: string[]) => ({ id: title, title, authors }));
  sources.ol.mockRejectedValue(new Error("Service indisponible"));
  sources.google.mockResolvedValue([volume]);
  const result = await tropeRow("fake-dating", "all");
  expect(result.length).toBeGreaterThan(1);
  expect(result.at(-1)?.title).toBe(volume.title);
  expect(sources.google.mock.calls.length).toBeLessThanOrEqual(3);
  await expect(tropeRow("fake-dating", "all")).resolves.toEqual(result);
  expect(sources.ol).toHaveBeenCalledTimes(1);
});
