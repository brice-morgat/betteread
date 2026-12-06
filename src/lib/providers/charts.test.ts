import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = (name: string) => readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const APPLE = fixture("apple-top.json");
const GOODREADS = fixture("goodreads-month.html");

let cacheDir: string;
beforeEach(async () => {
  cacheDir = await mkdtemp(path.join(os.tmpdir(), "br-charts-"));
  vi.stubEnv("CHARTS_CACHE_DIR", cacheDir);
  vi.resetModules(); // le blocage Google et le cache mémoire repartent de zéro
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await rm(cacheDir, { recursive: true, force: true });
});

/** Open Library connaît «Morsures»; Google Books refuse pour quota. */
function fakeWeb({ apple = 200, openLibrary = 200 } = {}) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    calls.push(url.href);
    if (url.host === "rss.marketingtools.apple.com") return new Response(APPLE, { status: apple });
    if (url.host === "www.googleapis.com") return new Response("{}", { status: 429 });
    const docs = /^Morsures/.test(url.searchParams.get("title") ?? url.searchParams.get("q") ?? "")
      ? [
          {
            key: "/works/OL46152365W",
            title: "Morsures",
            author_name: ["Maxime Chattam"],
            cover_i: 1,
            editions: { docs: [{ title: "Morsures", isbn: ["2226470107"] }] },
          },
        ]
      : [];
    return new Response(JSON.stringify({ docs }), { status: openLibrary });
  });
  return calls;
}

describe("parseurs", () => {
  it("lit le flux Apple et agrandit les couvertures", async () => {
    const { parseAppleFeed } = await import("./charts");
    const entries = parseAppleFeed(JSON.parse(APPLE));
    expect(entries).toHaveLength(4);
    const orlando = entries.find((e) => e.title === "Orlando")!;
    expect(orlando.authors).toEqual(["Lucinda Riley", "Harry Whittaker"]);
    expect(orlando.genres).toEqual(["Fiction et littérature"]);
    expect(orlando.releaseDate).toBe("2026-11-05");
    expect(orlando.coverUrl).toMatch(/\/300x450bb\.(png|jpg)$/);
    expect(parseAppleFeed({ feed: {} })).toEqual([]);
    expect(parseAppleFeed(null)).toEqual([]);
  });

  it("lit la page Goodreads du mois", async () => {
    const { parseGoodreadsPopular } = await import("./charts");
    const entries = parseGoodreadsPopular(GOODREADS);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ title: "Peculiar Stars", authors: ["Rebecca Yarros"] });
    expect(entries[0].coverUrl).toContain("._SX300_.jpg");
  });

  it("renvoie une liste vide si la page Goodreads change de forme", async () => {
    const { parseGoodreadsPopular } = await import("./charts");
    expect(parseGoodreadsPopular("<html><body>captcha</body></html>")).toEqual([]);
    expect(parseGoodreadsPopular('<script id="__NEXT_DATA__">{"props":{}}</script>')).toEqual([]);
    expect(parseGoodreadsPopular('<script id="__NEXT_DATA__">pas du json</script>')).toEqual([]);
  });

  it("ne retient comme récentes que les parutions passées des derniers mois", async () => {
    const { isRecent } = await import("./charts");
    const now = Date.parse("2026-12-05");
    expect(isRecent("2026-10-28", now)).toBe(true);
    expect(isRecent("2027-01-10", now)).toBe(false); // précommande
    expect(isRecent("2018-03-01", now)).toBe(false);
    expect(isRecent(undefined, now)).toBe(false);
  });
});

describe("popularFrance", () => {
  it("sans Google Books, affiche les titres retrouvés via Open Library", async () => {
    fakeWeb();
    const { popularFrance } = await import("./charts");
    const items = await popularFrance();
    expect(items.map((i) => [i.id, i.title])).toEqual([["isbn_9782226470102", "Morsures"]]);
    expect(items[0].coverUrl).toContain("mzstatic.com");
  });

  it("garde la dernière liste connue quand la source tombe, même après un redémarrage", async () => {
    fakeWeb();
    const first = await (await import("./charts")).popularFrance();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * 86400_000);
    vi.resetModules();
    fakeWeb({ apple: 504 });
    await expect((await import("./charts")).popularFrance()).resolves.toEqual(first);
    await (await import("./lastKnown")).listsSettled();
    await expect((await import("./charts")).popularFrance()).resolves.toEqual(first);
  });

  it("renvoie une liste vide, sans lever, quand tout est en panne", async () => {
    fakeWeb({ apple: 504 });
    const { popularFrance, recentFrance } = await import("./charts");
    await expect(popularFrance()).resolves.toEqual([]);
    await expect(recentFrance()).resolves.toEqual([]);
  });
});

describe("cachedList", () => {
  const never = new Promise<never>(() => {});

  it("sert la liste périmée sans attendre, puis la nouvelle", async () => {
    const { cachedList, listsSettled } = await import("./lastKnown");
    await cachedList("k", async () => ({ items: [1] }), { ttl: -1 });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = async () => (await gate, { items: [2] });
    await expect(cachedList("k", slow)).resolves.toEqual([1]);
    release();
    await listsSettled();
    await expect(cachedList("k", slow)).resolves.toEqual([2]);
  });

  it("à froid, rend à l'échéance ce qui est prêt et termine ensuite", async () => {
    const { cachedList, listsSettled } = await import("./lastKnown");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const build = async (publish: (items: number[]) => void) => {
      publish([1]);
      await gate;
      return { items: [1, 2] };
    };
    await expect(cachedList("k", build, { deadline: 20 })).resolves.toEqual([1]);
    // L'échéance est passée: un autre visiteur n'attend plus du tout.
    await expect(cachedList("k", build, { deadline: 60_000 })).resolves.toEqual([1]);
    release();
    await listsSettled();
    await expect(cachedList("k", build)).resolves.toEqual([1, 2]);
  });

  it("n'attend pas indéfiniment une source qui ne répond jamais", async () => {
    const { cachedList } = await import("./lastKnown");
    await expect(cachedList("k", () => never, { deadline: 20 })).resolves.toEqual([]);
  });

  it("garde l'ordre des entrées, même résolues dans le désordre", async () => {
    const { resolveList } = await import("./lastKnown");
    const published: number[][] = [];
    const built = await resolveList(
      [30, 1, 0, -1],
      async (ms) => {
        if (ms < 0) throw new Error("panne");
        await new Promise((r) => setTimeout(r, ms));
        return ms || null;
      },
      (items) => published.push(items),
    );
    expect(built).toEqual({ items: [30, 1], degraded: true });
    expect(published).toEqual([[1], [30, 1]]);
  });
});

describe("resolveBook", () => {
  it("cesse d'appeler des fournisseurs en panne après plusieurs échecs d'affilée", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => (calls++, new Response("{}", { status: 503 })));
    const { resolveBook } = await import("./aggregate");
    for (let i = 0; i < 20; i++) await expect(resolveBook(`Titre ${i}`, ["Personne"])).rejects.toThrow("indisponible");
    expect(calls).toBe(10); // 5 pour Google, 5 pour Open Library

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await expect(resolveBook("Encore", ["Personne"])).rejects.toThrow("indisponible");
    expect(calls).toBe(12); // nouvel essai après la pause
  });

  it("distingue un livre inconnu d'un catalogue indisponible", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"items":[],"docs":[]}'));
    const { resolveBook } = await import("./aggregate");
    await expect(resolveBook("Inconnu", ["Personne"])).resolves.toBeNull();

    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    await expect(resolveBook("Inconnu", ["Personne"])).rejects.toThrow("indisponible");
  });

  it("cesse d'appeler Google après un refus pour quota", async () => {
    const calls = fakeWeb();
    const { resolveBook } = await import("./aggregate");
    for (let i = 0; i < 2; i++) await resolveBook("Morsures", ["Maxime Chattam"], { requireCover: false });
    expect(calls.filter((c) => c.includes("googleapis"))).toHaveLength(1);
  });
});

describe("searchBooks en français", () => {
  it("se rabat sur Open Library quand Google Books refuse, avec la page demandée", async () => {
    const calls = fakeWeb();
    const { searchBooks } = await import("./aggregate");
    const page = await searchBooks("Morsures", { lang: "fr", page: 2, limit: 24 });
    expect(page.unavailable).toBe(false);
    expect(page.results.map((b) => b.id)).toEqual(["isbn_9782226470102"]);
    expect(calls.at(-1)).toContain("language=fre&offset=24");
  });

  it("signale l'indisponibilité plutôt qu'une absence de résultat", async () => {
    fakeWeb({ openLibrary: 503 });
    const { searchBooks } = await import("./aggregate");
    await expect(searchBooks("Morsures", { lang: "fr" })).resolves.toMatchObject({ unavailable: true, results: [] });
  });
});
