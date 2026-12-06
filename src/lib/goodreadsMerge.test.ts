import { describe, expect, it } from "vitest";
import type { GoodreadsRow } from "./goodreadsCsv";
import { planAdditive, planMerge, toIncoming, type Incoming, type Snapshot, type Values } from "./goodreadsMerge";
import { parseShelfPage } from "./goodreadsParsers";

const NOW = new Date("2026-12-05T10:00:00.000Z");
const local = (v: Partial<Values> = {}): Values => ({ status: null, rating: null, dateStarted: null, dateRead: null, ...v });
const incoming = (v: Partial<Incoming> = {}): Incoming => ({
  shelves: [],
  shelvesComplete: false,
  ...v,
});
const merge = (base: Snapshot | null, l: Partial<Values>, i: Partial<Incoming>, extra = {}) =>
  planMerge({ base, local: local(l), incoming: incoming(i), now: NOW, ...extra });

const row = (v: Partial<GoodreadsRow> = {}): GoodreadsRow => ({
  goodreadsId: "1",
  title: "T",
  authors: [],
  rating: null,
  status: null,
  customShelves: [],
  review: "",
  privateNotes: "",
  ...v,
});

describe.each([
  ["status", "to-read", "read", "reading"],
  ["rating", 3, 5, 4],
  ["dateStarted", "2026-01-01", "2026-02-01", "2026-03-01"],
  ["dateRead", "2026-01-02", "2026-02-02", "2026-03-02"],
] as const)("fusion à trois voies: %s", (field, old, next, mine) => {
  const base = { [field]: old } as Snapshot;
  const run = (l: unknown, i: unknown, extra = {}) =>
    merge(base, { [field]: l } as Partial<Values>, { [field]: i } as Partial<Incoming>, extra);

  it("seul Goodreads a changé: on propage", () => {
    const p = run(old, next);
    expect(p.decisions[field]).toBe("apply");
    expect(p.snapshot[field]).toBe(next);
    expect(p.conflicts).toEqual({});
  });

  it("seul l'ici a changé: on garde", () => {
    const p = run(mine, old);
    expect(p.decisions[field]).toBe("unchanged");
    expect(p.conflicts).toEqual({});
  });

  it("les deux ont changé: on garde l'ici et on note le conflit", () => {
    const p = run(mine, next);
    expect(p.decisions[field]).toBe("conflict");
    expect(p.conflicts[field]).toEqual({ local: mine, goodreads: next, at: NOW.toISOString() });
    expect(p.snapshot[field]).toBe(next);
  });

  it("les deux ont fait le même changement: pas de conflit", () => {
    expect(run(next, next).decisions[field]).toBe("converged");
  });

  it("valeur non fournie: ni retrait ni oubli", () => {
    const p = merge(base, { [field]: old } as Partial<Values>, {});
    expect(p.decisions[field]).toBe("absent");
    expect(p.snapshot[field]).toBe(old);
  });

  it("jamais vu: aucune propagation ni conflit", () => {
    const p = merge(null, { [field]: mine } as Partial<Values>, { [field]: next } as Partial<Incoming>);
    expect(p.decisions[field]).toBe("first");
    expect(p.snapshot[field]).toBe(next);
    expect(p.conflicts).toEqual({});
  });
});

describe("conflits", () => {
  const conflicts = { rating: { local: 2, goodreads: 5, at: "x" } };

  it("reste affiché tant que les deux côtés diffèrent", () => {
    expect(merge({ rating: 5 }, { rating: 2 }, { rating: 5 }, { conflicts }).conflicts).toEqual(conflicts);
  });

  it("disparaît quand les deux côtés se rejoignent", () => {
    expect(merge({ rating: 5 }, { rating: 5 }, { rating: 5 }, { conflicts }).conflicts).toEqual({});
  });

  it("ne revient pas à la synchro suivante après avoir été ignoré", () => {
    expect(merge({ rating: 5 }, { rating: 2 }, { rating: 5 }).conflicts).toEqual({});
  });

  it("un retrait de note sur Goodreads contre une modification ici garde la note d'ici", () => {
    expect(merge({ rating: 3 }, { rating: 4 }, { rating: null }).decisions.rating).toBe("conflict");
  });

  it("un envoi en attente protège le statut", () => {
    const p = merge({ status: "to-read" }, { status: "to-read" }, { status: "read" }, { statusLocked: true });
    expect(p.decisions.status).toBe("conflict");
  });

  it("un envoi en attente ne bloque pas les autres champs", () => {
    expect(merge({ rating: 3 }, { rating: 3 }, { rating: 4 }, { statusLocked: true }).decisions.rating).toBe("apply");
  });
});

describe("retraits (désactivés par défaut)", () => {
  it.each(["rating", "dateStarted", "dateRead"] as const)("%s vidé sur Goodreads: signalé, appliqué sur demande", (field) => {
    const value = field === "rating" ? 4 : "2026-01-02";
    const base = { [field]: value } as Snapshot;
    const l = { [field]: value } as Partial<Values>;
    const i = { [field]: null } as Partial<Incoming>;
    const p = merge(base, l, i);
    expect(p.decisions[field]).toBe("conflict");
    expect(p.conflicts[field]).toMatchObject({ local: value, goodreads: null });
    expect(p.snapshot[field]).toBeNull();
    expect(merge(base, l, i, { removals: true }).decisions[field]).toBe("apply");
  });

  it("liste quittée sur Goodreads: non retirée, et la référence avance", () => {
    const p = merge({ shelves: ["a"] }, {}, { shelves: [], shelvesComplete: true });
    expect(p).toMatchObject({ removeShelves: [], blockedShelves: ["a"], snapshot: { shelves: [] } });
  });
});

describe("note précise", () => {
  it.each([
    [4.75, 5],
    [0.5, 1],
  ])("passer de %d à %d est un vrai changement", (before, after) => {
    expect(merge({ rating: before }, { rating: before }, { rating: after }).decisions.rating).toBe("apply");
  });
});

describe("étagères personnalisées", () => {
  const full = (shelves: string[]) => ({ shelves, shelvesComplete: true });

  it("ajoute et retire ce qui a changé sur Goodreads", () => {
    const p = merge({ shelves: ["a", "b"] }, {}, full(["b", "c"]), { removals: true });
    expect(p.addShelves).toEqual(["c"]);
    expect(p.removeShelves).toEqual(["a"]);
    expect(p.snapshot.shelves).toEqual(["b", "c"]);
  });

  it("ne rajoute pas une étagère retirée ici et inchangée sur Goodreads", () => {
    expect(merge({ shelves: ["a"] }, {}, full(["a"]))).toMatchObject({ addShelves: [], removeShelves: [] });
  });

  it("première vue: ajouts seulement", () => {
    expect(merge(null, {}, full(["a"]))).toMatchObject({ addShelves: ["a"], removeShelves: [] });
  });

  it("liste incomplète: aucun retrait, référence conservée", () => {
    const p = merge({ shelves: ["a"] }, {}, { shelves: [] });
    expect(p.removeShelves).toEqual([]);
    expect(p.snapshot.shelves).toEqual(["a"]);
  });

  it("une liste incomplète ne devient pas la référence", () => {
    expect(merge(null, {}, { shelves: [] }).snapshot.shelves).toBeUndefined();
  });
});

describe("import CSV (ajouts seulement)", () => {
  it("ne propage rien et ne remplace aucune référence, mais complète ce qui manque", () => {
    const p = planAdditive({
      base: { rating: 5, shelves: ["a"] },
      incoming: incoming({ rating: 2, status: "read", shelves: ["z"] }),
    });
    expect(p.decisions.rating).toBe("first");
    expect(p.removeShelves).toEqual([]);
    expect(p.snapshot).toEqual({ rating: 5, status: "read", shelves: ["a"] });
  });
});

describe("ce que chaque source permet d'affirmer", () => {
  it("une ligne sans indication n'affirme rien sur les valeurs absentes", () => {
    expect(toIncoming(row())).toEqual(incoming());
  });

  const shelfHtml = (cells: string) =>
    `<table id="books"><tr class="bookalike"><td class="field title"><a href="/book/show/1">T</a></td>${cells}</tr></table>`;
  const parse = (cells: string) => toIncoming(parseShelfPage(shelfHtml(cells)).rows[0]);

  it("étagère: «not set» et 0 étoile veulent dire vide", () => {
    const i = parse(
      `<td class="field rating"><div class="stars" data-rating="0"></div></td>
       <td class="field shelves"><a class="shelfLink">read</a></td>
       <td class="field date_started"><div class="value"><span class="greyText">not set</span></div></td>
       <td class="field date_read"><div class="value"><span class="greyText">not set</span></div></td>`,
    );
    expect(i).toMatchObject({ rating: null, dateStarted: null, dateRead: null, shelves: [], shelvesComplete: true });
  });

  it("étagère: une cellule absente ou illisible reste inconnue", () => {
    const i = parse(`<td class="field date_read"><div class="value"><span class="date_read_value">2024</span></div></td>`);
    expect(i.rating).toBeUndefined();
    expect(i.dateStarted).toBeUndefined();
    expect(i.dateRead).toBeUndefined();
    expect(i.shelvesComplete).toBe(false);
  });
});
