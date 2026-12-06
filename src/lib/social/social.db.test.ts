/** Fil d'activité et notifications sur une base SQLite jetable (migrations rejouées). */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-feed-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("../db").db;
let act: typeof import("./activity");
let notif: typeof import("./notifications");
let lib: typeof import("../library");
let goalsDb: typeof import("../goalsDb");
let goals: typeof import("../goals");
let importer: typeof import("../importGoodreads");

beforeAll(async () => {
  ({ db } = await import("../db"));
  const root = path.resolve(process.cwd(), "prisma/migrations");
  for (const name of fs.readdirSync(root).sort()) {
    const file = path.join(root, name, "migration.sql");
    if (!fs.existsSync(file)) continue;
    const sql = fs.readFileSync(file, "utf8").replace(/^\s*--.*$/gm, "");
    for (const statement of sql.split(";").map((s) => s.trim())) {
      if (statement) await db.$executeRawUnsafe(statement);
    }
  }
  act = await import("./activity");
  notif = await import("./notifications");
  lib = await import("../library");
  goalsDb = await import("../goalsDb");
  goals = await import("../goals");
  importer = await import("../importGoodreads");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
const user = async (activityVisibility = "private") =>
  (await db.user.create({ data: { email: `f${++n}@test.local`, passwordHash: "x", handle: `lecteur${n}`, activityVisibility } })).id;
const book = async () => (await db.book.create({ data: { title: `Livre ${++n}`, authors: JSON.stringify(["Auteur"]) } })).id;
const befriend = async (a: string, b: string) => {
  const [userLowId, userHighId] = a < b ? [a, b] : [b, a];
  await db.friendship.create({ data: { userLowId, userHighId, requestedById: a } });
};
/** Statut changé comme le fait /api/library (action de l'utilisateur). */
const status = async (u: string, b: string, s: "to-read" | "reading" | "read" | null) => {
  await lib.setStatus(u, b, s);
  await act.onStatusChanged(u, b, s);
};

describe("fil d'activité", () => {
  it("privé par défaut: un ami ne voit rien tant que l'auteur n'a pas accepté de partager", async () => {
    const a = await user();
    const b = await user();
    await befriend(a, b);
    await status(b, await book(), "reading");
    expect(await db.activity.count({ where: { userId: b } })).toBe(1);
    expect((await act.listFeed(a)).items).toEqual([]);
    await db.user.update({ where: { id: b }, data: { activityVisibility: "friends" } });
    const feed = await act.listFeed(a);
    expect(feed.items.map((i) => i.kind)).toEqual(["started"]);
    expect(feed.items[0].text).toMatch(/a commencé « Livre/);
  });

  it("un non-ami ne voit aucune activité; réseau de trois comptes isolé", async () => {
    const a = await user("friends");
    const b = await user("friends");
    const c = await user("friends");
    await befriend(a, b);
    await befriend(b, c);
    await status(b, await book(), "read");
    await status(c, await book(), "reading");
    expect((await act.listFeed(a)).items.map((i) => i.actor.id)).toEqual([b]);
    expect((await act.listFeed(c)).items.map((i) => i.actor.id)).toEqual([b]);
    expect((await act.listFeed(b)).items.map((i) => i.actor.id)).toEqual([c]);
    // Blocage: plus rien.
    await db.block.create({ data: { blockerId: a, blockedId: b } });
    expect((await act.listFeed(a)).items).toEqual([]);
  });

  it("dédoublonnage et retour en arrière; payload limité à la note et l'année", async () => {
    const a = await user("friends");
    const b = await book();
    await db.review.create({ data: { userId: a, bookId: b, rating: 4, content: "Texte secret de l'avis" } });
    await status(a, b, "read");
    await status(a, b, "read");
    const rows = await db.activity.findMany({ where: { userId: a, kind: "finished" } });
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].payload!)).toEqual({ rating: 4, year: goals.currentYear() });
    expect(rows[0].payload).not.toContain("secret");
    await status(a, b, "to-read");
    expect(await db.activity.count({ where: { userId: a } })).toBe(0);
    expect(act.cleanPayload({ rating: 3, year: 2026, text: "x" } as never)).toBe('{"rating":3,"year":2026}');
  });

  it("review_shared: visible même avec activité privée, disparaît si l'avis repasse privé", async () => {
    const a = await user();
    const b = await user();
    await befriend(a, b);
    const bk = await book();
    const review = await db.review.create({ data: { userId: b, bookId: bk, content: "Contenu confidentiel", visibility: "friends" } });
    await act.recordActivity(b, "review_shared", bk);
    const feed = await act.listFeed(a);
    expect(feed.items.map((i) => i.kind)).toEqual(["review_shared"]);
    expect(feed.items[0].href).toContain("#avis-amis");
    expect(JSON.stringify(feed)).not.toContain("confidentiel");
    await db.review.update({ where: { id: review.id }, data: { visibility: "private" } });
    expect((await act.listFeed(a)).items).toEqual([]);
  });

  it("objectif atteint: une seule fois par année", async () => {
    const a = await user("friends");
    await goalsDb.setGoal(a, { year: goals.currentYear(), target: 2 });
    await status(a, await book(), "read");
    expect(await db.activity.count({ where: { userId: a, kind: "goal_reached" } })).toBe(0);
    await status(a, await book(), "read");
    await status(a, await book(), "read");
    await act.checkGoalReached(a);
    expect(await db.activity.count({ where: { userId: a, kind: "goal_reached" } })).toBe(1);
  });

  it("la synchro et l'import Goodreads ne créent aucune activité", async () => {
    const a = await user("friends");
    await goalsDb.setGoal(a, { year: goals.currentYear(), target: 1 });
    const row = (id: string, s: "read" | "reading") => ({
      goodreadsId: `gr-${a}-${id}`, title: `Importé ${id} ${a}`, authors: [`Auteur ${id}`], rating: 5, status: s,
      customShelves: [], review: "Texte", privateNotes: "", dateRead: new Date(),
    });
    await importer.importGoodreadsRows(a, [row("1", "read"), row("2", "reading")]);
    await importer.importGoodreadsRows(a, [row("3", "read")], { live: true });
    expect(await db.activity.count({ where: { userId: a } })).toBe(0);
  });

  it("pagination par curseur: 45 événements -> 20, 20, 5 sans doublon, ordre stable à égalité", async () => {
    const a = await user();
    const b = await user("friends");
    await befriend(a, b);
    const at = new Date("2026-11-01T10:00:00Z");
    for (let i = 0; i < 45; i++) {
      const bk = await book();
      await db.activity.create({
        data: { userId: b, kind: "started", bookId: bk, dedupeKey: `${b}:started:${bk}`, createdAt: i < 10 ? at : new Date(at.getTime() - i * 1000) },
      });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      const page: Awaited<ReturnType<typeof act.listFeed>> = await act.listFeed(a, cursor);
      sizes.push(page.items.length);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([20, 20, 5]);
    expect(new Set(seen).size).toBe(45);
    const all = await db.activity.findMany({ where: { userId: b }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    expect(seen).toEqual(all.map((r) => r.id));
  });
});

describe("notifications", () => {
  const make = (userId: string, actorId: string, bookId: string, extra: Record<string, unknown> = {}) =>
    db.notification.create({ data: { userId, actorId, bookId, kind: "review_comment", ...extra } });

  it("compteur, marquer lu, tout lu, isolation entre destinataires", async () => {
    const a = await user();
    const b = await user();
    const c = await user();
    await befriend(a, b);
    await befriend(c, b);
    const bk = await book();
    const n1 = await make(a, b, bk);
    await make(a, b, bk, { kind: "review_shared" });
    await make(a, b, bk, { kind: "type_inconnu" });
    await make(c, b, bk);
    expect(await notif.unreadCount(a)).toBe(3);
    const list = await notif.listNotifications(a);
    expect(list.items).toHaveLength(3);
    expect(list.items.find((i) => i.kind === "type_inconnu")?.text).toMatch(/nouvelle activité/);
    expect(await notif.markRead(a, { ids: [n1.id] })).toBe(1);
    expect(await notif.unreadCount(a)).toBe(2);
    // Un autre destinataire ne peut pas marquer les notifications de A.
    const other = await db.notification.findFirstOrThrow({ where: { userId: c } });
    expect(await notif.markRead(a, { ids: [other.id] })).toBe(0);
    await notif.markRead(a, { all: true });
    expect(await notif.unreadCount(a)).toBe(0);
    expect(await notif.unreadCount(c)).toBe(1);
  });

  it("chapitre non lu: masqué et non compté, puis visible après lecture; non-ami ou bloqué: masqué", async () => {
    const a = await user();
    const b = await user();
    const stranger = await user();
    await befriend(a, b);
    const bk = await book();
    await make(a, b, bk, { kind: "chapter_review", chapter: 3 });
    await make(a, stranger, bk);
    expect(await notif.unreadCount(a)).toBe(0);
    await notif.markRead(a, { all: true });
    await db.bookChapters.create({ data: { userId: a, bookId: bk, total: 10 } });
    await db.chapterRead.create({ data: { userId: a, bookId: bk, chapter: 3 } });
    // « Tout lu » n'a pas touché la notification masquée.
    expect(await notif.unreadCount(a)).toBe(1);
    const p1 = await notif.notificationPulse(a);
    expect(p1.latest).not.toBeNull();
    await db.block.create({ data: { blockerId: b, blockedId: a } });
    expect(await notif.unreadCount(a)).toBe(0);
  });

  it("marquer lu par chapitre ne touche ni les autres chapitres ni les autres utilisateurs", async () => {
    const a = await user();
    const b = await user();
    await befriend(a, b);
    const bk = await book();
    await make(a, b, bk, { kind: "chapter_comment", chapter: 1 });
    await make(a, b, bk, { kind: "chapter_comment", chapter: 2 });
    await make(b, a, bk, { kind: "chapter_comment", chapter: 1 });
    expect(await notif.markRead(a, { bookId: bk, chapter: 1 })).toBe(1);
    expect(await db.notification.count({ where: { readAt: null, bookId: bk } })).toBe(2);
  });

  it("pagination et nettoyage des lues de plus de 90 jours", async () => {
    const a = await user();
    const b = await user();
    await befriend(a, b);
    const bk = await book();
    const old = new Date(Date.now() - 91 * 86_400_000);
    await make(a, b, bk, { readAt: old, createdAt: old });
    await make(a, b, bk, { createdAt: old }); // non lue: conservée
    for (let i = 0; i < 22; i++) await make(a, b, bk);
    const p1 = await notif.listNotifications(a);
    expect(p1.items).toHaveLength(20);
    const p2 = await notif.listNotifications(a, p1.nextCursor);
    expect(p2.items).toHaveLength(3);
    expect(p2.nextCursor).toBeNull();
    expect(new Set([...p1.items, ...p2.items].map((i) => i.id)).size).toBe(23);
  });
});
