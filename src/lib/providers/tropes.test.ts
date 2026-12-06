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
