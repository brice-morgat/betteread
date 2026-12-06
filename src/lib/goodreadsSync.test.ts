/**
 * Synchro Goodreads de bout en bout sur une base SQLite jetable (dossier temporaire), créée avec les vraies
 * migrations. La base de développement n'est jamais touchée.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { GoodreadsRow } from "./goodreadsCsv";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-sync-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;

let db: typeof import("./db").db;
let lib: typeof import("./library");
let notes: typeof import("./notes");
let importer: typeof import("./importGoodreads");
let ingest: typeof import("./ingestGoodreads");
let state: typeof import("./syncState");
let ops: typeof import("./syncOps");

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
  lib = await import("./library");
  notes = await import("./notes");
  importer = await import("./importGoodreads");
  ingest = await import("./ingestGoodreads");
  state = await import("./syncState");
  ops = await import("./syncOps");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

let n = 0;
/** Un utilisateur et un livre neufs par test. */
async function setup(link: { writeEnabled?: boolean; account?: string; confirmed?: boolean } = {}) {
  const id = String(++n + 1000);
  const user = await db.user.create({ data: { email: `u${id}@test.local`, passwordHash: "x" } });
  await db.syncLink.create({
    data: {
      userId: user.id,
      provider: "goodreads",
      tokenHash: `hash-${id}`,
      writeEnabled: link.writeEnabled ?? false,
      goodreadsUserId: link.account ?? null,
      goodreadsUserConfirmed: link.confirmed ?? false,
    },
  });
  const row = (v: Partial<GoodreadsRow> = {}): GoodreadsRow => ({
    goodreadsId: id,
    title: `Livre ${id}`,
    authors: ["A"],
    rating: null,
    status: null,
    customShelves: [],
    review: "",
    privateNotes: "",
    ...v,
  });
  /** Synchro d'une étagère lue en direct. */
  const sync = (v: Partial<GoodreadsRow>, opts: { goodreadsWins?: boolean } = {}) =>
    importer.importGoodreadsRows(user.id, [row(v)], { live: true, ...opts });
  const bookId = async () =>
    (await db.externalRef.findUniqueOrThrow({ where: { provider_externalId: { provider: "goodreads", externalId: id } } }))
      .bookId;
  const read = async () => {
    const book = await bookId();
    const [s, progress, review, snapshot, lists] = await Promise.all([
      lib.getState(user.id, book),
      db.readingProgress.findUnique({ where: { userId_bookId: { userId: user.id, bookId: book } } }),
      notes.getReview(user.id, book),
      db.goodreadsSnapshot.findUnique({ where: { userId_bookId: { userId: user.id, bookId: book } } }),
      db.shelf.findMany({ where: { userId: user.id, kind: "custom", items: { some: { bookId: book } } } }),
    ]);
    return {
      status: s.status,
      startedAt: progress?.startedAt?.toISOString().slice(0, 10) ?? null,
      finishedAt: progress?.finishedAt?.toISOString().slice(0, 10) ?? null,
      rating: review?.rating ?? null,
      review,
      snapshot: snapshot ? JSON.parse(snapshot.data) : null,
      conflicts: snapshot?.conflicts ? JSON.parse(snapshot.conflicts) : {},
      lists: lists.map((l) => l.name).sort(),
    };
  };
  return { userId: user.id, id, row, sync, bookId, read };
}

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

function bookHtml(id: string, v: { shelf: string; rating?: number; text?: string }) {
  const ap = {
    ROOT_QUERY: { [`getBookByLegacyId({"legacyId":"${id}"})`]: { __ref: "Book:b" } },
    "Book:b": {
      legacyId: Number(id),
      title: `Livre ${id}`,
      viewerShelving: { shelf: { name: v.shelf }, review: { preciseRating: v.rating ?? null, text: v.text ?? null } },
    },
  };
  return `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { apolloState: ap } } })}</script>`;
}

describe("fiche livre: ajouts seulement", () => {
  it("ne remplace ni statut ni note, et ne devient pas une référence", async () => {
    const t = await setup({ writeEnabled: true });
    await t.sync({ status: "reading", rating: 4, dateStarted: day("2026-01-02") });
    const before = await t.read();

    await ingest.ingestBookPage(t.userId, bookHtml(t.id, { shelf: "read", rating: 1 }));

    const after = await t.read();
    expect(after).toMatchObject({ status: "reading", rating: 4, startedAt: "2026-01-02", finishedAt: null });
    expect(after.snapshot).toEqual(before.snapshot);
  });

  it("n'écrase pas un statut d'ici jamais vu sur une étagère, même avec l'écriture activée", async () => {
    const t = await setup({ writeEnabled: true });
    await importer.importGoodreadsRows(t.userId, [t.row({ status: "to-read" })]);
    await ingest.ingestBookPage(t.userId, bookHtml(t.id, { shelf: "read" }));
    expect((await t.read()).status).toBe("to-read");
  });

  it("ajoute à un livre inconnu sans dater à aujourd'hui, et sans effet sur la synchro d'étagère suivante", async () => {
    const t = await setup();
    await ingest.ingestBookPage(t.userId, bookHtml(t.id, { shelf: "read", rating: 2 }));
    expect(await t.read()).toMatchObject({ status: "read", rating: 2, finishedAt: null, snapshot: null });

    // La vraie bibliothèque dit autre chose: rien n'est déduit de la fiche, la valeur d'ici reste.
    await t.sync({ status: "to-read", rating: 5 });
    expect(await t.read()).toMatchObject({ status: "read", rating: 2 });
  });

  it("un avis supprimé ici ne revient pas", async () => {
    const t = await setup();
    const html = bookHtml(t.id, { shelf: "read", text: "Mon avis" });
    await ingest.ingestBookPage(t.userId, html);
    await notes.saveReview(t.userId, await t.bookId(), { rating: null, content: "" });
    await ingest.ingestBookPage(t.userId, html);
    expect((await t.read()).review).toBeNull();
  });
});

describe("retraits faits sur Goodreads", () => {
  const first = {
    status: "read" as const,
    rating: 4,
    dateRead: day("2026-03-04"),
    customShelves: ["favoris"],
    allShelves: true,
  };
  const cleared = {
    status: "read" as const,
    customShelves: [],
    allShelves: true,
    empty: ["rating", "dateRead"] as ("rating" | "dateRead")[],
  };

  it("par défaut: tout est conservé et signalé dans l'état de la synchro", async () => {
    const t = await setup();
    await t.sync(first);
    const summary = await t.sync(cleared);

    const after = await t.read();
    expect(after).toMatchObject({ rating: 4, finishedAt: "2026-03-04", lists: ["favoris"] });
    expect(summary.conflicts).toBe(3);
    expect(summary.listsRemoved).toBe(0);
    const shown = (await state.syncState(t.userId)).conflicts;
    expect(shown.map((c) => c.field).sort()).toEqual(["dateRead", "lists", "rating"]);
    expect(shown.find((c) => c.field === "lists")).toMatchObject({ local: "favoris", goodreads: null });
  });

  it("activer ensuite les retraits ne rejoue pas ceux déjà signalés", async () => {
    const t = await setup();
    await t.sync(first);
    await t.sync(cleared);
    vi.stubEnv("GOODREADS_SYNC_REMOVALS", "true");
    await t.sync(cleared);
    const after = await t.read();
    expect(after).toMatchObject({ rating: 4, finishedAt: "2026-03-04", lists: ["favoris"] });
    expect(Object.keys(after.conflicts).sort()).toEqual(["dateRead", "lists", "rating"]);
  });

  it("activés: ils sont répercutés, avis réduit à une note compris", async () => {
    vi.stubEnv("GOODREADS_SYNC_REMOVALS", "true");
    const t = await setup();
    await t.sync(first);
    await t.sync(cleared);
    expect(await t.read()).toMatchObject({ review: null, finishedAt: null, lists: [], conflicts: {} });
  });

  it("le signalement d'une liste disparaît si on la quitte aussi ici, et peut être ignoré", async () => {
    const t = await setup();
    await t.sync(first);
    await t.sync(cleared);
    const [conflict] = (await state.syncState(t.userId)).conflicts.filter((c) => c.field === "lists");
    await state.dismissConflict(t.userId, conflict.id, "lists");
    await t.sync(cleared);
    expect((await t.read()).conflicts.lists).toBeUndefined();

    const u = await setup();
    await u.sync(first);
    await u.sync(cleared);
    const list = await db.shelf.findFirstOrThrow({ where: { userId: u.userId, kind: "custom" } });
    await lib.removeFromList(u.userId, list.id, await u.bookId());
    await u.sync(cleared);
    expect((await u.read()).conflicts.lists).toBeUndefined();
  });

  it("une relecture avec date effacée garde la date d'ici", async () => {
    const t = await setup();
    await t.sync(first);
    await t.sync({ status: "reading", empty: ["dateRead"] });
    expect(await t.read()).toMatchObject({ status: "reading", finishedAt: "2026-03-04" });
  });
});

describe("statut reçu sans dates", () => {
  it("ne date pas à aujourd'hui, puis reprend la vraie date sans conflit", async () => {
    const t = await setup();
    await t.sync({ status: "reading", empty: ["dateRead"] });
    await t.sync({ status: "read" });
    expect((await t.read()).finishedAt).toBeNull();

    await t.sync({ status: "read", dateRead: day("2026-02-10") });
    expect(await t.read()).toMatchObject({ finishedAt: "2026-02-10", conflicts: {} });
  });

  it("date jamais vue auparavant: complète le champ vide", async () => {
    const t = await setup();
    await t.sync({ status: "read" });
    expect(await t.read()).toMatchObject({ startedAt: null, finishedAt: null });
    await t.sync({ status: "read", dateStarted: day("2026-02-01"), dateRead: day("2026-02-10") });
    expect(await t.read()).toMatchObject({ startedAt: "2026-02-01", finishedAt: "2026-02-10", conflicts: {} });
  });

  it("garde le début connu ici", async () => {
    const t = await setup();
    await t.sync({ status: "reading", dateStarted: day("2026-01-05") });
    await t.sync({ status: "read" });
    expect(await t.read()).toMatchObject({ startedAt: "2026-01-05", finishedAt: null });
  });
});

describe("après un envoi confirmé", () => {
  const done = (id: string) => ({
    id,
    status: 200,
    body: JSON.stringify({ data: { shelveBook: { shelving: { shelf: { name: "read" } } } } }),
  });

  async function pushRead(seenBefore: boolean) {
    const t = await setup({ writeEnabled: true });
    if (seenBefore) await t.sync({ status: "reading" });
    else await importer.importGoodreadsRows(t.userId, [t.row()]);
    const book = await t.bookId();
    await lib.setStatus(t.userId, book, "read");
    await ops.enqueueShelve(t.userId, book, "read");
    const op = await db.syncOp.findFirstOrThrow({ where: { userId: t.userId } });
    expect((await ops.recordResults(t.userId, [done(op.id)])).done).toBe(1);
    return t;
  }

  it.each([true, false])("une page périmée n'annule pas le changement (valeur d'avant connue: %s)", async (known) => {
    const t = await pushRead(known);
    const finishedAt = (await t.read()).finishedAt;
    await t.sync({ status: "reading", empty: ["dateRead"] }, { goodreadsWins: true });
    expect(await t.read()).toMatchObject({ status: "read", finishedAt, conflicts: {}, snapshot: { status: "read" } });
  });

  it("passé le délai, un retour fait sur Goodreads est repris", async () => {
    const t = await pushRead(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 16 * 60 * 1000);
    await t.sync({ status: "reading" });
    const after = await t.read();
    expect(after.status).toBe("reading");
    expect(after.snapshot.pushed).toBeUndefined();
  });

  it("pendant le délai, un autre statut que celui d'avant est repris", async () => {
    const t = await pushRead(true);
    await t.sync({ status: "to-read" });
    expect((await t.read()).status).toBe("to-read");
  });
});

describe("compte Goodreads", () => {
  const shelf = (id: string) => `https://www.goodreads.com/review/list/${id}?shelf=all`;
  const html = (id: string) =>
    `<table id="books"><tr class="bookalike"><td class="field title"><a href="/book/show/${id}">T${id}</a></td>
     <td class="field shelves"><a class="shelfLink">read</a></td></tr></table>`;

  it("un identifiant retenu par une ancienne version doit être confirmé avant tout import", async () => {
    const t = await setup({ account: "555" });
    await expect(ingest.ingestShelfPage(t.userId, html(t.id), shelf("555"), true)).rejects.toThrow(/confirmez/);
    expect(await db.shelfItem.count({ where: { shelf: { userId: t.userId } } })).toBe(0);
    expect((await ops.pendingWork(t.userId)).listUrl).toContain("/review/list?");

    await state.saveGoodreadsAccount(t.userId, "555");
    await ingest.ingestShelfPage(t.userId, html(t.id), shelf("555"));
    expect((await t.read()).status).toBe("read");
    expect((await ops.pendingWork(t.userId)).listUrl).toContain("/review/list/555?");
  });

  it("la première synchro complète propose le compte sans importer", async () => {
    const t = await setup();
    await expect(ingest.ingestShelfPage(t.userId, html(t.id), shelf("777"), true)).rejects.toThrow(/confirmez/);
    const link = await db.syncLink.findFirstOrThrow({ where: { userId: t.userId } });
    expect(link).toMatchObject({ goodreadsUserId: "777", goodreadsUserConfirmed: false });
  });

  /** Statut gardé ici contre Goodreads (modifié des deux côtés). */
  async function kept() {
    const t = await setup({ writeEnabled: true, account: "1", confirmed: true });
    await t.sync({ status: "to-read" });
    await lib.setStatus(t.userId, await t.bookId(), "reading");
    await t.sync({ status: "read" }, { goodreadsWins: true });
    expect((await t.read()).status).toBe("reading");
    return t;
  }

  it("retirer puis reconfirmer le même compte ne remplace pas les statuts conservés", async () => {
    const t = await kept();
    const before = await t.read();
    await state.saveGoodreadsAccount(t.userId, null);
    await state.saveGoodreadsAccount(t.userId, "1");
    expect((await t.read()).snapshot).toEqual(before.snapshot);
    await t.sync({ status: "read" }, { goodreadsWins: true });
    expect((await t.read()).status).toBe("reading");
  });

  it("changer de compte ne remplace pas non plus ce qui est ici", async () => {
    const t = await kept();
    const other = await db.book.create({ data: { title: "Avec avis", authors: "[]" } });
    await db.goodreadsSnapshot.create({ data: { userId: t.userId, bookId: other.id, data: '{"reviewSeen":true,"rating":3}' } });
    await state.saveGoodreadsAccount(t.userId, null);
    await state.saveGoodreadsAccount(t.userId, "2");
    expect(await t.read()).toMatchObject({ snapshot: { keepLocal: true }, conflicts: {} });
    const reset = await db.goodreadsSnapshot.findFirstOrThrow({ where: { userId: t.userId, bookId: other.id } });
    expect(JSON.parse(reset.data)).toEqual({ keepLocal: true, reviewSeen: true });
    await t.sync({ status: "read" }, { goodreadsWins: true });
    await t.sync({ status: "read" }, { goodreadsWins: true });
    expect((await t.read()).status).toBe("reading");
  });
});

describe("échec au milieu d'un livre", () => {
  it("rien n'est écrit, et la synchro suivante reprend proprement", async () => {
    const t = await setup();
    await t.sync({ status: "reading", dateStarted: day("2026-01-05") });
    const before = await t.read();
    await db.$executeRawUnsafe(
      `CREATE TRIGGER fail_review BEFORE INSERT ON "Review" BEGIN SELECT RAISE(ABORT, 'panne'); END`,
    );
    const next = { status: "read" as const, rating: 5, customShelves: ["favoris"], dateRead: day("2026-02-10") };
    try {
      const summary = await t.sync(next);
      expect(summary.errors).toHaveLength(1);
      expect(summary).toMatchObject({ statusUpdated: 0, listsAdded: 0, booksMatched: 0 });
      expect(await t.read()).toEqual(before);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER fail_review`);
    }
    await t.sync(next);
    expect(await t.read()).toMatchObject({ status: "read", finishedAt: "2026-02-10", rating: 5, lists: ["favoris"] });
  });
});

describe("envoi d'une note", () => {
  const answer = (id: string, preciseRating: number) => ({
    id,
    status: 200,
    body: JSON.stringify({ data: { rateBook: { review: { rating: Math.round(preciseRating), preciseRating } } } }),
  });

  async function rated(from: number, to: number) {
    const t = await setup({ writeEnabled: true });
    await t.sync({ status: "read", rating: from });
    const book = await t.bookId();
    await notes.saveReview(t.userId, book, { rating: to, content: "" });
    expect(await ops.enqueueRating(t.userId, book, to)).toBe(true);
    const op = await db.syncOp.findFirstOrThrow({ where: { userId: t.userId, kind: "rate" } });
    return { t, book, op };
  }

  it("reste en attente sans être écrasée, puis une page périmée ne l'annule pas", async () => {
    const { t, op } = await rated(3, 4.75);
    await t.sync({ status: "read", rating: 2 });
    expect((await t.read()).rating).toBe(4.75);

    expect((await ops.recordResults(t.userId, [answer(op.id, 4.75)])).done).toBe(1);
    await t.sync({ status: "read", rating: 2 }); // dernière note vue avant l'envoi
    expect(await t.read()).toMatchObject({ rating: 4.75, conflicts: {}, snapshot: { rating: 4.75 } });
  });

  it("une note renvoyée différente n'est pas considérée comme faite", async () => {
    const { t, op } = await rated(3, 4.75);
    expect((await ops.recordResults(t.userId, [answer(op.id, 5)])).failed).toBe(1);
  });

  it("une note effacée ici annule l'envoi en attente", async () => {
    const { t, book } = await rated(3, 4);
    expect(await ops.enqueueRating(t.userId, book, null)).toBe(false);
    expect(await db.syncOp.count({ where: { userId: t.userId } })).toBe(0);
  });

  it("n'envoie rien tant que l'écriture est désactivée", async () => {
    const t = await setup();
    await t.sync({ status: "read" });
    expect(await ops.enqueueRating(t.userId, await t.bookId(), 4)).toBe(false);
  });
});
