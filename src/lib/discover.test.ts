import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartItem } from "./providers/charts";
import type { FrenchEdition } from "./providers/translate";

vi.mock("@/lib/db", () => ({ db: {} }));

let cacheDir: string;
beforeEach(async () => {
  cacheDir = await mkdtemp(path.join(os.tmpdir(), "br-discover-"));
  vi.stubEnv("CHARTS_CACHE_DIR", cacheDir);
  vi.resetModules();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // Aucun appel réseau dans ces tests.
  vi.stubGlobal("fetch", () => Promise.reject(new Error("réseau interdit")));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await rm(cacheDir, { recursive: true, force: true });
});

const src = (id: string, title: string): ChartItem => ({ id, title, authors: ["A. Auteur"], coverUrl: `https://c/${id}.jpg` });
const fr = (isbn: string, title: string, method: FrenchEdition["method"] = "wikipedia"): FrenchEdition => ({
  id: `isbn_${isbn}`,
  title,
  authors: ["A. Auteur"],
  isbn13: isbn,
  coverUrl: `https://c/${isbn}.jpg`,
  method,
});

type Convert = typeof import("./providers/translate").convertEditions;
const converter =
  (editions: (FrenchEdition | null)[], extra: { failed?: number; capped?: boolean } = {}): Convert =>
  async (items, onResolved) => {
    editions.forEach((e, i) => onResolved?.(i, e));
    return { editions: editions.slice(0, items.length), failed: extra.failed ?? 0, capped: extra.capped ?? false };
  };

describe("frenchRow", () => {
  it("garde l'ordre, écarte les livres sans édition et retire les doublons de la même œuvre", async () => {
    const { frenchRow } = await import("./discover");
    const items = [src("ol_1", "A"), src("ol_2", "B"), src("ol_3", "C"), src("ol_4", "A bis")];
    const out = await frenchRow(
      "ordre",
      async () => items,
      converter([fr("9782000000001", "Un"), null, fr("9782000000003", "Trois"), fr("9782000000001", "Un")]),
    );
    expect(out.map((i) => i.id)).toEqual(["isbn_9782000000001", "isbn_9782000000003"]);
    expect(out[0]).toMatchObject({ title: "Un", originalId: "ol_1", coverUrl: "https://c/9782000000001.jpg" });
  });

  it("garde la fiche d'origine d'un livre déjà français", async () => {
    const { frenchRow } = await import("./discover");
    const out = await frenchRow(
      "deja",
      async () => [src("ol_9", "Le Petit Prince")],
      converter([{ id: "ol_9", title: "Le Petit Prince", authors: ["A. Auteur"], isbn13: "", method: "already-french" }]),
    );
    expect(out).toEqual([src("ol_9", "Le Petit Prince")]);
  });

  it("publie au fur et à mesure: la rangée affiche ce qui est prêt à l'échéance", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // les entrées-sorties restent réelles
    const { frenchRow } = await import("./discover");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Convert = async (items, onResolved) => {
      onResolved?.(1, fr("9782000000002", "Deux"));
      await gate;
      onResolved?.(0, fr("9782000000001", "Un"));
      return { editions: [], failed: 0, capped: false };
    };
    const pending = frenchRow("progressif", async () => [src("ol_1", "A"), src("ol_2", "B")], slow);
    let result: ChartItem[] | undefined;
    void pending.then((r) => (result = r));
    for (let i = 0; i < 40 && !result; i++) {
      await new Promise((r) => setImmediate(r)); // laisse la lecture du cache disque se terminer
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(result?.map((i) => i.id)).toEqual(["isbn_9782000000002"]);
    release();
  });

  it("ne lève jamais: panne de la conversion ou de la source = liste vide, rangée marquée incomplète", async () => {
    const { frenchRow, isRowIncomplete } = await import("./discover");
    const boom: Convert = async () => {
      throw new Error("tout a échoué");
    };
    expect(await frenchRow("panne", async () => [src("ol_1", "A")], boom)).toEqual([]);
    expect(isRowIncomplete("panne")).toBe(true);
    expect(await frenchRow("source", async () => Promise.reject(new Error("OL en panne")), boom)).toEqual([]);
  });

  it("signale une rangée incomplète (échecs ou plafond) puis complète", async () => {
    const { frenchRow, isRowIncomplete } = await import("./discover");
    const one = [src("ol_1", "A")];
    await frenchRow("partiel", async () => one, converter([fr("9782000000001", "Un")], { failed: 1 }));
    expect(isRowIncomplete("partiel")).toBe(true);
    await frenchRow("plafond", async () => one, converter([fr("9782000000001", "Un")], { capped: true }));
    expect(isRowIncomplete("plafond")).toBe(true);
    await frenchRow("complet", async () => one, converter([fr("9782000000001", "Un")]));
    expect(isRowIncomplete("complet")).toBe(false);
  });

  it("sert la seconde fois depuis le cache sans rappeler la source", async () => {
    const { frenchRow } = await import("./discover");
    const source = vi.fn(async () => [src("ol_1", "A")]);
    const conv = converter([fr("9782000000001", "Un")]);
    await frenchRow("cache", source, conv);
    await frenchRow("cache", source, conv);
    expect(source).toHaveBeenCalledTimes(1);
  });
});

describe("convertedRows", () => {
  it("n'ajoute aucune rangée convertie hors du mode français", async () => {
    const { convertedRows } = await import("./discover");
    expect(convertedRows("all")).toEqual([]);
  });

  it("propose Goodreads, tendances et les cinq genres en mode français, avec un minimum de 5", async () => {
    const { convertedRows, OL_ROWS } = await import("./discover");
    const rows = convertedRows("fr");
    expect(rows).toHaveLength(2 + OL_ROWS.length);
    expect(rows[0].title).toBe("Sorties populaires du mois (Goodreads), en français");
    expect(rows[1].title).toBe("Tendances du moment, en français");
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows.every((r) => r.min === 5 && r.converted)).toBe(true);
  });
});
