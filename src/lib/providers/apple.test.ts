import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { searchAppleFr } from "./apple";
import { newestFrench } from "./googlebooks";

afterEach(() => vi.unstubAllGlobals());

it("classe les ebooks français par nombre de notes, même sans note pour les petites sélections", async () => {
  const fixture = readFileSync(path.join(__dirname, "__fixtures__", "apple-search-fantasy.json"), "utf8");
  const fetch = vi.fn(async () => new Response(fixture));
  vi.stubGlobal("fetch", fetch);
  const books = await searchAppleFr("fantasy");
  expect(fetch.mock.calls).toHaveLength(1);
  expect(books[0]).toMatchObject({ title: "La Huitième Couleur", ratingCount: 539 });
  expect(books.every((b) => !b.genres?.includes("Livres") && b.coverUrl?.includes("300x450bb"))).toBe(true);
  expect(books.some((b) => b.title.includes("Golden Curse"))).toBe(false);
  expect(books.at(-1)?.ratingCount).toBe(0);
});

it("écarte les précommandes, fiches sommaires et éditions anglophones des nouveautés", async () => {
  const info = {
    title: "Un roman", authors: ["Ada"], description: "Une histoire. ".repeat(20),
    imageLinks: { thumbnail: "https://img/1" }, publishedDate: "2020-01-03", language: "fr",
    industryIdentifiers: [{ type: "ISBN_13", identifier: "9782226429537" }],
  };
  const items = [info, { ...info, language: "en" }, { ...info, publishedDate: "2099-12-01" },
    { ...info, description: "Bref" }, { ...info, industryIdentifiers: [{ type: "ISBN_13", identifier: "9780399590504" }] }]
    .map((volumeInfo, i) => ({ id: String(i), volumeInfo }));
  vi.stubGlobal("fetch", async () => Response.json({ items }));
  expect((await newestFrench()).map((b) => b.book.externalId)).toEqual(["0"]);
});
