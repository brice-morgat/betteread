import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = (name: string) => readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const WIKI = fixture("wikipedia-langlinks.json");
const ACOTAR = fixture("google-fr-acotar.json");
const FOURTH_WING = fixture("google-fr-fourth-wing.json");
const NO_WIKI = JSON.stringify({ batchcomplete: true, query: { pages: [] } });

// Table EditionLink simulée par une Map (aucune base réelle).
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("@/lib/db", () => ({
  db: {
    editionLink: {
      updateMany: async ({ where, data }: { where: { key: string }; data: { sourceRef: string } }) => {
        const row = store.get(where.key);
        if (row && !row.sourceRef) store.set(where.key, { ...row, ...data });
      },
      findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in.flatMap((k) => (store.has(k) ? [store.get(k)!] : [])),
      upsert: async ({ create, update, where }: { create: Record<string, unknown>; update: Record<string, unknown>; where: { key: string } }) => {
        store.set(where.key, { ...(store.get(where.key) ?? create), ...update, key: where.key });
      },
    },
  },
}));

beforeEach(() => {
  store.clear();
  vi.resetModules(); // disjoncteur Google et budget repartent de zéro
  vi.stubEnv("GOOGLE_DAILY_BUDGET", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Web {
  wiki?: string;
  wikiStatus?: number;
  googleStatus?: number;
  google?: (q: string) => string;
}

/** Wikipédia et Google Books simulés; renvoie les URL appelées. */
function fakeWeb({ wiki = WIKI, wikiStatus = 200, googleStatus = 200, google }: Web = {}) {
  const calls = { wiki: [] as string[], google: [] as string[] };
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    if (url.host === "en.wikipedia.org") {
      calls.wiki.push(url.href);
      return new Response(wiki, { status: wikiStatus });
    }
    if (url.host === "www.googleapis.com") {
      const q = url.searchParams.get("q") ?? "";
      calls.google.push(q);
      if (googleStatus !== 200) return new Response("{}", { status: googleStatus });
      const body =
        google?.(q) ??
        (q.includes('intitle:"Un palais') ? ACOTAR : q.includes('intitle:"Fourth Wing"') ? FOURTH_WING : "{}");
      return new Response(body, { status: 200 });
    }
    throw new Error(`réseau interdit: ${url.href}`);
  });
  return calls;
}

const ACOTAR_Q = { title: "A Court of Thorns and Roses", authors: ["Sarah J. Maas"] };
const FW_Q = { title: "Fourth Wing", authors: ["Rebecca Yarros"] };
const ACHILLES_Q = { title: "The Song of Achilles", authors: ["Madeline Miller"] };

describe("editionKey", () => {
  it("ignore tome, casse et accents", async () => {
    const { editionKey } = await import("./translate");
    expect(editionKey("Dune (Tome 1)", ["Frank Herbert"])).toBe(editionKey("Dune", ["Frank Herbert"]));
    expect(editionKey("L'Étranger", ["Albert Camus"])).toBe(editionKey("l'etranger", ["albert camus"]));
    expect(editionKey("Dune: Deluxe", ["Frank Herbert"])).toBe("dune|herbert");
  });

  it("réduit l'auteur à son nom de famille sans points", async () => {
    const { editionKey } = await import("./translate");
    expect(editionKey("The Hobbit", ["J. R. R. Tolkien"])).toBe("the hobbit|tolkien");
    expect(editionKey("The Hobbit", [])).toBe("the hobbit|");
  });
});

describe("looksFrench", () => {
  it.each(["Un palais d'épines et de roses", "La Bibliothèque de minuit", "L'Étranger", "Les Sept Maris d'Evelyn Hugo"])(
    "reconnaît %s",
    async (t) => expect((await import("./translate")).looksFrench(t)).toBe(true),
  );
  it.each(["The Name of the Wind", "Dune", "Normal People", "Fourth Wing", "A Game of Thrones"])(
    "ne prend pas %s pour du français",
    async (t) => expect((await import("./translate")).looksFrench(t)).toBe(false),
  );
});

describe("parseLanglinks", () => {
  it("suit normalisations et redirections, et retire (roman)/(livre)", async () => {
    const { parseLanglinks } = await import("./translate");
    const out = parseLanglinks(JSON.parse(WIKI), [
      "A Court of Thorns and Roses (novel)",
      "Fourth Wing",
      "Atomic Habits",
      "Atomic Habits (novel)",
    ]);
    expect(out.get("A Court of Thorns and Roses (novel)")).toBe("Un palais d'épines et de roses");
    expect(out.get("Fourth Wing")).toBe("Fourth Wing");
    expect(out.get("Atomic Habits")).toBeUndefined();
    expect(out.get("Atomic Habits (novel)")).toBeUndefined();

    const withParens = {
      query: { pages: [{ title: "Dune", langlinks: [{ lang: "fr", title: "Dune (roman)" }] }, { title: "Project Hail Mary", langlinks: [{ lang: "fr", "*": "Projet Dernière Chance (livre)" }] }] },
    };
    const o2 = parseLanglinks(withParens, ["Dune", "Project Hail Mary"]);
    expect(o2.get("Dune")).toBe("Dune");
    expect(o2.get("Project Hail Mary")).toBe("Projet Dernière Chance");
    expect(parseLanglinks(null, ["X"]).get("X")).toBeUndefined();
  });
});

describe("pickEdition", () => {
  const book = (over: Record<string, unknown>) => ({
    provider: "googlebooks" as const,
    externalId: String(over.title),
    title: "Un palais d'épines et de roses",
    authors: ["Sarah J. Maas"],
    isbn13: "9782012000012",
    language: "fr",
    coverUrl: "https://c/1.jpg",
    description: "x".repeat(120),
    ...over,
  });

  it("choisit le tome 1 parmi tome 5, intégrale et tome 1", async () => {
    const { pickEdition } = await import("./translate");
    const hit = pickEdition(
      [
        book({ title: "Un palais d'épines et de roses - Tome 05", isbn13: "9782012000055" }),
        book({ title: "Un palais d'épines et de roses - L'intégrale", isbn13: "9782012000099" }),
        book({ title: "Un palais d'épines et de roses" }),
      ],
      ["Un palais d'épines et de roses"],
      ["Sarah J. Maas"],
    );
    expect(hit?.isbn13).toBe("9782012000012");
  });

  it("écarte carnet, résumé, non français, ISBN 978-0 et autre auteur", async () => {
    const { pickEdition } = await import("./translate");
    const t = ["Un palais d'épines et de roses"];
    const a = ["Sarah J. Maas"];
    expect(pickEdition([book({ title: "Un palais d'épines et de roses - Le carnet officiel" })], t, a)).toBeNull();
    expect(pickEdition([book({ title: "Résumé du livre Un palais d'épines et de roses" })], t, a)).toBeNull();
    expect(pickEdition([book({ language: "en" })], t, a)).toBeNull();
    expect(pickEdition([book({ isbn13: "9780747532743" })], t, a)).toBeNull();
    expect(pickEdition([book({ authors: ["Jeanne Dupont"] })], t, a)).toBeNull();
  });

  it("préfère couverture et description, puis l'édition la plus récente", async () => {
    const { pickEdition } = await import("./translate");
    const t = ["Un palais d'épines et de roses"];
    const a = ["Sarah J. Maas"];
    const bare = book({ isbn13: "9782012000029", coverUrl: undefined, description: undefined, publishedYear: 2024 });
    const old = book({ isbn13: "9782012000030", publishedYear: 2019 });
    const recent = book({ isbn13: "9782012000031", publishedYear: 2023 });
    expect(pickEdition([bare, old, recent], t, a)?.isbn13).toBe("9782012000031");
  });

  it("n'accepte pas un autre titre qui contient le titre cherché (L'empereur-dieu de Dune)", async () => {
    const { pickEdition } = await import("./translate");
    const a = ["Sarah J. Maas"];
    expect(pickEdition([book({ title: "L'empereur-dieu de Dune" })], ["Dune"], a)).toBeNull();
    expect(pickEdition([book({ title: "Dune - Version française" })], ["Dune"], a)).not.toBeNull();
  });

  it("applique l'exclusion carnet/intégrale aussi à la requête libre", async () => {
    const { pickEdition } = await import("./translate");
    const hit = pickEdition([book({ title: "Un rien peut tout changer - le carnet officiel" })], ["Atomic Habits"], ["Sarah J. Maas"], { anyTitle: true });
    expect(hit).toBeNull();
  });

  it("n'accepte pas un tome 2 quand le tome 1 est demandé", async () => {
    const { pickEdition } = await import("./translate");
    const hit = pickEdition([book({ title: "Dune 2" }), book({ title: "Dune - Tome 2" })], ["Dune"], ["Sarah J. Maas"]);
    expect(hit).toBeNull();
  });
});

describe("convertEditions", () => {
  it("trouve ACOTAR par Wikipédia + Google, avec une seule requête Wikipédia pour le lot", async () => {
    const calls = fakeWeb();
    const { findFrenchEditions } = await import("./translate");
    const out = await findFrenchEditions([ACOTAR_Q, { title: "Atomic Habits", authors: ["James Clear"] }, FW_Q]);
    expect(calls.wiki).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: "isbn_9782012000012",
      title: "Un palais d'épines et de roses",
      method: "wikipedia",
      googleId: "acotar1",
    });
    expect(out[0]?.coverUrl).toMatch(/^https:\/\//);
    expect(calls.google[0]).toContain('intitle:"Un palais d\'épines et de roses" inauthor:"maas"');
  });

  it("passe au titre anglais (étape C) quand Wikipédia n'a pas de lien", async () => {
    fakeWeb({ wiki: NO_WIKI });
    const { findFrenchEditions } = await import("./translate");
    const [fw] = await findFrenchEditions([FW_Q]);
    expect(fw).toMatchObject({ id: "isbn_9782378760010", method: "intitle-en" });
  });

  it("renvoie null pour The Song of Achilles (aucun pont, étape D sans indice) et le mémorise", async () => {
    const chant = JSON.stringify({
      items: [
        {
          id: "chant",
          volumeInfo: {
            title: "Le Chant d'Achille",
            authors: ["Madeline Miller"],
            description: "Patrocle, jeune prince exilé, grandit auprès d'Achille, fils de la déesse Thétis, dans une amitié qui devient amour.",
            industryIdentifiers: [{ type: "ISBN_13", identifier: "9782253100010" }],
            imageLinks: { thumbnail: "http://books.google.com/chant.jpg" },
            language: "fr",
          },
        },
      ],
    });
    fakeWeb({ google: (q) => (q.startsWith('"The Song') ? chant : "{}") });
    const { findFrenchEditions } = await import("./translate");
    expect(await findFrenchEditions([ACHILLES_Q])).toEqual([null]);
    expect([...store.values()][0]).toMatchObject({ status: "none", author: "Madeline Miller" });
  });

  it("accepte la requête libre quand la description cite le titre anglais", async () => {
    const beach = JSON.stringify({
      items: [
        {
          id: "beach",
          volumeInfo: {
            title: "Comme dans un roman d'été",
            authors: ["Emily Henry"],
            description: "Beach Read: January et Gus, deux auteurs que tout oppose, échangent leurs genres pour surmonter leur panne.",
            industryIdentifiers: [{ type: "ISBN_13", identifier: "9782253200020" }],
            imageLinks: { thumbnail: "http://books.google.com/beach.jpg" },
            language: "fr",
          },
        },
      ],
    });
    fakeWeb({ wiki: NO_WIKI, google: (q) => (q.startsWith('"Beach Read"') ? beach : "{}") });
    const { findFrenchEditions } = await import("./translate");
    const [e] = await findFrenchEditions([{ title: "Beach Read", authors: ["Emily Henry"] }]);
    expect(e).toMatchObject({ title: "Comme dans un roman d'été", method: "free-query" });
  });

  it("écrit EditionLink puis ne refait aucun appel au second passage", async () => {
    const calls = fakeWeb();
    const { findFrenchEditions } = await import("./translate");
    const first = await findFrenchEditions([ACOTAR_Q, ACHILLES_Q]);
    expect(first[0]?.id).toBe("isbn_9782012000012");
    expect(store.size).toBe(2);
    expect(store.get("a court of thorns and roses|maas")).toMatchObject({ status: "found", frIsbn13: "9782012000012" });
    const wiki = calls.wiki.length;
    const google = calls.google.length;

    const second = await findFrenchEditions([ACOTAR_Q, ACHILLES_Q]);
    expect(second[0]).toMatchObject({ id: "isbn_9782012000012", title: "Un palais d'épines et de roses" });
    expect(second[1]).toBeNull();
    expect(calls.wiki).toHaveLength(wiki);
    expect(calls.google).toHaveLength(google);
  });

  it("expire found après 180 jours et none après 30 jours", async () => {
    const { convertEditions, linkIsValid, FOUND_TTL, NONE_TTL } = await import("./translate");
    const now = Date.now();
    const at = (ms: number) => new Date(now - ms);
    expect(linkIsValid({ status: "found", checkedAt: at(FOUND_TTL - 1000) }, now)).toBe(true);
    expect(linkIsValid({ status: "found", checkedAt: at(FOUND_TTL + 1000) }, now)).toBe(false);
    expect(linkIsValid({ status: "none", checkedAt: at(NONE_TTL - 1000) }, now)).toBe(true);
    expect(linkIsValid({ status: "none", checkedAt: at(NONE_TTL + 1000) }, now)).toBe(false);

    // Un « none » de 31 jours est recherché de nouveau; un de 10 jours ne l'est pas.
    const calls = fakeWeb();
    const row = (days: number) => ({ key: "a court of thorns and roses|maas", status: "none", checkedAt: at(days * 86400_000), frTitle: null });
    store.set("a court of thorns and roses|maas", row(10));
    expect((await convertEditions([ACOTAR_Q])).editions[0]).toBeNull();
    expect(calls.google).toHaveLength(0);
    store.set("a court of thorns and roses|maas", row(31));
    expect((await convertEditions([ACOTAR_Q])).editions[0]?.id).toBe("isbn_9782012000012");
    expect(calls.google.length).toBeGreaterThan(0);
  });

  it("n'écrit rien quand Google répond 429, et le disjoncteur coupe les appels suivants", async () => {
    const calls = fakeWeb({ googleStatus: 429 });
    const { findFrenchEditions } = await import("./translate");
    await expect(findFrenchEditions([ACOTAR_Q])).rejects.toThrow(/indisponible/);
    expect(store.size).toBe(0);
    const n = calls.google.length;
    expect(n).toBe(1);
    await expect(findFrenchEditions([FW_Q])).rejects.toThrow();
    expect(calls.google).toHaveLength(n); // disjoncteur ouvert: aucun nouvel appel
    expect(store.size).toBe(0);
  });

  it("ne mémorise pas une absence quand Wikipédia est en panne", async () => {
    fakeWeb({ wiki: "{}", wikiStatus: 503 });
    const { findFrenchEditions } = await import("./translate");
    expect(await findFrenchEditions([ACHILLES_Q])).toEqual([null]);
    expect(store.size).toBe(0);
    // Mais un livre trouvé grâce aux repli est mémorisé.
    expect((await findFrenchEditions([FW_Q]))[0]?.method).toBe("intitle-en");
    expect(store.size).toBe(1);
  });

  it("ne lève pas pour un échec isolé: les autres livres sont convertis", async () => {
    fakeWeb({
      google: (q) => {
        if (q.includes("yarros")) throw new Error("x");
        return q.includes('intitle:"Un palais') ? ACOTAR : "{}";
      },
    });
    const { convertEditions } = await import("./translate");
    const r = await convertEditions([ACOTAR_Q, FW_Q]);
    expect(r.editions[0]?.id).toBe("isbn_9782012000012");
    expect(r.failed).toBe(1);
  });

  it("laisse tel quel un livre déjà français, sans aucun appel", async () => {
    const calls = fakeWeb();
    const { findFrenchEditions } = await import("./translate");
    const out = await findFrenchEditions([
      { title: "Dune", authors: ["Frank Herbert"], id: "isbn_9782266320481" },
      { title: "La Bibliothèque de minuit", authors: ["Matt Haig"], id: "ol_OL1W" },
    ]);
    expect(out.map((e) => e?.method)).toEqual(["already-french", "already-french"]);
    expect(out[0]?.isbn13).toBe("9782266320481");
    expect(calls.wiki).toHaveLength(0);
    expect(calls.google).toHaveLength(0);
  });

  it("limite les recherches réseau par appel et le signale", async () => {
    const calls = fakeWeb();
    const { convertEditions } = await import("./translate");
    const r = await convertEditions([ACOTAR_Q, FW_Q, ACHILLES_Q], undefined, 1);
    expect(r.capped).toBe(true);
    expect(r.editions[0]?.id).toBe("isbn_9782012000012");
    expect(r.editions[1]).toBeNull();
    expect(calls.wiki).toHaveLength(1);
    expect(store.size).toBe(1);
  });

  it("annonce chaque livre dès qu'il est réglé", async () => {
    fakeWeb();
    const { convertEditions } = await import("./translate");
    const seen: number[] = [];
    await convertEditions(
      [ACOTAR_Q, { title: "Dune", authors: ["Frank Herbert"], id: "isbn_9782266320481" }],
      (i) => seen.push(i),
    );
    expect(seen[0]).toBe(1); // le livre déjà français passe avant les recherches
    expect(seen).toContain(0);
  });
});

describe("budget Google", () => {
  it("n'émet aucun appel Google au-delà du budget et renvoie le cache", async () => {
    vi.stubEnv("GOOGLE_DAILY_BUDGET", "1");
    const calls = fakeWeb();
    const { convertEditions } = await import("./translate");
    // Le cache connaît ACOTAR; Achille exige Google (deux recherches, une seule autorisée).
    store.set("a court of thorns and roses|maas", {
      key: "a court of thorns and roses|maas",
      status: "found",
      checkedAt: new Date(),
      method: "wikipedia",
      frTitle: "Un palais d'épines et de roses",
      frAuthors: JSON.stringify(["Sarah J. Maas"]),
      frIsbn13: "9782012000012",
      frGoogleId: "acotar1",
      frCoverUrl: "https://c/1.jpg",
    });
    const r = await convertEditions([ACOTAR_Q, ACHILLES_Q]);
    expect(r.editions[0]?.id).toBe("isbn_9782012000012");
    expect(calls.google).toHaveLength(1); // le budget est vide après la première recherche
    expect(r.editions[1]).toBeNull();
    expect(r.failed).toBe(1);
    const before = calls.google.length;
    await expect(convertEditions([FW_Q])).rejects.toThrow();
    expect(calls.google).toHaveLength(before);
    // Rien n'est mémorisé sur un livre dont la recherche a été interrompue par le budget.
    expect(store.has("the song of achilles|miller")).toBe(false);
  });

  it("compte par jour UTC et se remet à zéro le lendemain", async () => {
    vi.stubEnv("GOOGLE_DAILY_BUDGET", "2");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T23:00:00Z"));
    const q = await import("./quota");
    expect(q.consumeGoogleBudget()).toBe(true);
    expect(q.consumeGoogleBudget()).toBe(true);
    expect(q.consumeGoogleBudget()).toBe(false);
    expect(q.googleBudgetLeft()).toBe(0);
    vi.setSystemTime(new Date("2026-12-07T00:30:00Z"));
    expect(q.consumeGoogleBudget()).toBe(true);
    expect(q.googleBudgetLeft()).toBe(1);
    vi.useRealTimers();
  });
});
