/** Discussions par chapitre sur une base SQLite jetable (migrations rejouées). */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-disc-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("../db").db;
let d: typeof import("./discussions");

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
  d = await import("./discussions");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => d.resetPublishLimits());

let n = 0;
const user = async () => {
  const id = ++n;
  const u = await db.user.create({ data: { email: `disc${id}@test.local`, passwordHash: "x", name: `U${id}`, handle: `u${id}` } });
  return u.id;
};
const book = async () => (await db.book.create({ data: { title: `Livre ${++n}`, authors: "[]" } })).id;
const befriend = (a: string, b: string) => {
  const [low, high] = a < b ? [a, b] : [b, a];
  return db.friendship.create({ data: { userLowId: low, userHighId: high, requestedById: low } });
};
const plan = (userId: string, bookId: string, total = 10) => db.bookChapters.create({ data: { userId, bookId, total } });
const read = (userId: string, bookId: string, chapter: number) => db.chapterRead.create({ data: { userId, bookId, chapter } });
const unread = (userId: string, bookId: string, chapter: number) => db.chapterRead.deleteMany({ where: { userId, bookId, chapter } });
const finish = async (userId: string, bookId: string) => {
  const shelf = await db.shelf.create({ data: { userId, kind: "read", name: "Lu" } });
  await db.shelfItem.create({ data: { shelfId: shelf.id, bookId } });
};

/** A et B amis, livre commun, chapitres définis; A a lu le chapitre 3. */
async function duo() {
  const a = await user();
  const b = await user();
  const bk = await book();
  await befriend(a, b);
  await plan(a, bk);
  await plan(b, bk);
  await read(a, bk, 3);
  return { a, b, bk };
}
const publish = (userId: string, bookId: string, chapter = 3, content = "Très bon ||la mort de X||") =>
  d.saveMyChapterReview(userId, bookId, chapter, { rating: 4.5, content, spoilerAll: false, visibility: "friends" });

describe("canSeeChapterThread (pur)", () => {
  const base = { friends: true, blocked: false, viewerReadChapters: [3], viewerFinished: false, viewerTotal: 10, chapter: 3 };
  it("ami + chapitre lu", () => expect(d.canSeeChapterThread(base)).toBe(true));
  it("ami + chapitre non lu (même déverrouillé)", () =>
    expect(d.canSeeChapterThread({ ...base, viewerReadChapters: [1, 2] })).toBe(false));
  it("ami + livre terminé", () => expect(d.canSeeChapterThread({ ...base, viewerReadChapters: [], viewerFinished: true })).toBe(true));
  it("non-ami, bloqué", () => {
    expect(d.canSeeChapterThread({ ...base, friends: false })).toBe(false);
    expect(d.canSeeChapterThread({ ...base, blocked: true })).toBe(false);
  });
  it("sans total de chapitres et livre non terminé", () => expect(d.canSeeChapterThread({ ...base, viewerTotal: null })).toBe(false));
});

describe("visibilité", () => {
  it("un non-ami ne voit rien, même avec l'identifiant exact", async () => {
    const { a, bk } = await duo();
    const c = await user();
    await plan(c, bk);
    await read(c, bk, 3);
    const r = await publish(a, bk);
    const t = await d.getChapterThread(c, bk, 3);
    expect(t.visible && t.items).toEqual([]);
    await expect(d.addComment(c, r.id, { content: "Coucou", spoilerAll: false })).rejects.toMatchObject({ status: 404 });
  });

  it("un ami sans le chapitre lu ne reçoit ni contenu ni décompte", async () => {
    const { a, b, bk } = await duo();
    await publish(a, bk);
    expect(await d.getChapterThread(b, bk, 3)).toEqual({ visible: false });
    await read(b, bk, 2); // chapitre 3 seulement déverrouillé
    expect(await d.getChapterThread(b, bk, 3)).toEqual({ visible: false });
    expect(await d.getChapterUnread(b, bk)).toEqual({});
  });

  it("lu -> visible; démarqué -> de nouveau masqué; livre terminé -> visible", async () => {
    const { a, b, bk } = await duo();
    await publish(a, bk);
    await read(b, bk, 3);
    const t = await d.getChapterThread(b, bk, 3);
    expect(t.visible && t.items.map((i) => [i.author.id, i.rating, i.content])).toEqual([[a, 4.5, "Très bon ||la mort de X||"]]);
    expect(t.visible && t.items[0].authorTotal).toBe(10);
    await unread(b, bk, 3);
    expect(await d.getChapterThread(b, bk, 3)).toEqual({ visible: false });
    await finish(b, bk);
    expect((await d.getChapterThread(b, bk, 3)).visible).toBe(true);
  });

  it("un brouillon n'est vu que de son auteur", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    await d.saveMyChapterReview(a, bk, 3, { rating: 3, content: "", spoilerAll: false, visibility: "private" });
    const tb = await d.getChapterThread(b, bk, 3);
    expect(tb.visible && tb.items).toEqual([]);
    const ta = await d.getChapterThread(a, bk, 3);
    expect(ta.visible && ta.mine?.visibility).toBe("private");
    expect(ta.visible && ta.myThread).toBeNull();
    expect(await db.notification.count({ where: { actorId: a } })).toBe(0);
  });

  it("blocage: contenus et non-lus disparaissent", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    await publish(a, bk);
    expect(await d.getChapterUnread(b, bk)).toEqual({ 3: 1 });
    await db.block.create({ data: { blockerId: b, blockedId: a } });
    const t = await d.getChapterThread(b, bk, 3);
    expect(t.visible && t.items).toEqual([]);
    expect(await d.getChapterUnread(b, bk)).toEqual({});
  });

  it("réseau A-B, B-C: A et C ne se voient pas", async () => {
    const { a, b, bk } = await duo();
    const c = await user();
    await befriend(b, c);
    await plan(c, bk);
    await read(c, bk, 3);
    await read(b, bk, 3);
    const rb = await publish(b, bk);
    await d.addComment(a, rb.id, { content: "Réponse de A", spoilerAll: false });
    await d.addComment(c, rb.id, { content: "Réponse de C", spoilerAll: false });
    await publish(c, bk);
    const ta = await d.getChapterThread(a, bk, 3);
    expect(ta.visible && ta.items.map((i) => i.author.id)).toEqual([b]);
    expect(ta.visible && ta.items[0].comments.map((x) => x.content)).toEqual(["Réponse de A"]);
    // A n'est pas notifié de la réponse de C (non-amis).
    expect(await db.notification.count({ where: { userId: a, actorId: c } })).toBe(0);
  });

  it("écrire un avis exige d'avoir lu le chapitre", async () => {
    const { b, bk } = await duo();
    await expect(publish(b, bk)).rejects.toMatchObject({ status: 409 });
    await expect(
      d.saveMyChapterReview(b, bk, 3, { rating: null, content: "  ", spoilerAll: false, visibility: "private" }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("réponses", () => {
  it("répondre, mention du destinataire, édition et suppression de son propre contenu", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    const r = await publish(a, bk);
    const c1 = await d.addComment(b, r.id, { content: "D'accord", spoilerAll: false });
    const c2 = await d.addComment(a, r.id, { content: "Merci", spoilerAll: false, parentId: c1.id });
    await expect(d.editComment(a, c1.id, { content: "Piraté", spoilerAll: false })).rejects.toMatchObject({ status: 404 });
    await d.editComment(b, c1.id, { content: "Tout à fait", spoilerAll: true });
    let t = await d.getChapterThread(b, bk, 3);
    let cs = t.visible ? t.items[0].comments : [];
    expect(cs.map((c) => [c.content, c.replyTo, c.mine])).toEqual([
      ["Tout à fait", null, true],
      ["Merci", (await db.user.findUniqueOrThrow({ where: { id: b } })).handle, false],
    ]);
    expect(cs[0].spoilerAll).toBe(true);
    // Supprimée avec une réponse: conservée vide.
    expect(await d.deleteComment(b, c1.id)).toBe("emptied");
    t = await d.getChapterThread(a, bk, 3);
    cs = t.visible && t.myThread ? t.myThread.comments : [];
    expect(cs.map((c) => [c.deleted, c.content])).toEqual([[true, ""], [false, "Merci"]]);
    // Sans réponse: suppression réelle.
    expect(await d.deleteComment(a, c2.id)).toBe("deleted");
    expect(await db.comment.count({ where: { id: c2.id } })).toBe(0);
    await expect(d.deleteComment(a, c1.id)).rejects.toMatchObject({ status: 404 });
  });

  it("parent d'un autre avis refusé; avis non publié invisible", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    await read(b, bk, 4);
    await read(a, bk, 4);
    const r3 = await publish(a, bk, 3);
    const r4 = await publish(a, bk, 4);
    const c = await d.addComment(b, r3.id, { content: "Ok", spoilerAll: false });
    await expect(d.addComment(b, r4.id, { content: "x", spoilerAll: false, parentId: c.id })).rejects.toMatchObject({ status: 404 });
    await d.saveMyChapterReview(a, bk, 4, { rating: 2, content: "", spoilerAll: false, visibility: "private" });
    await expect(d.addComment(b, r4.id, { content: "x", spoilerAll: false })).rejects.toMatchObject({ status: 404 });
  });

  it("supprimer mon avis supprime réponses et notifications", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    const r = await publish(a, bk);
    await d.addComment(b, r.id, { content: "Ok", spoilerAll: false });
    await d.deleteMyChapterReview(a, bk, 3);
    expect(await db.comment.count({ where: { chapterReviewId: r.id } })).toBe(0);
    expect(await db.notification.count({ where: { chapterReviewId: r.id } })).toBe(0);
  });

  it("débit: la 31e publication en une minute est refusée (429)", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    const r = await publish(a, bk); // 1
    for (let i = 0; i < 29; i++) await d.addComment(a, r.id, { content: `m${i}`, spoilerAll: false });
    await expect(d.addComment(a, r.id, { content: "de trop", spoilerAll: false })).rejects.toMatchObject({ status: 429 });
  });
});

describe("notifications et non-lus", () => {
  it("publier notifie chaque ami une seule fois, même après retrait puis republication", async () => {
    const { a, b, bk } = await duo();
    const c = await user();
    await befriend(a, c);
    await publish(a, bk);
    await d.saveMyChapterReview(a, bk, 3, { rating: 4, content: "modifié", spoilerAll: false, visibility: "friends" });
    await d.saveMyChapterReview(a, bk, 3, { rating: 4, content: "modifié", spoilerAll: false, visibility: "private" });
    await publish(a, bk);
    const rows = await db.notification.findMany({ where: { actorId: a } });
    expect(rows.map((r) => r.userId).sort()).toEqual([b, c].sort());
    expect(rows.every((r) => r.kind === "chapter_review" && r.chapter === 3 && r.bookId === bk)).toBe(true);
    // Aucune colonne de texte d'avis dans Notification.
    expect(Object.keys(rows[0]).sort()).toEqual(
      ["actorId", "bookId", "chapter", "chapterReviewId", "commentId", "createdAt", "id", "kind", "readAt", "reviewId", "userId"].sort(),
    );
  });

  it("une réponse notifie l'auteur et les participants, jamais soi-même, une fois par réponse", async () => {
    const { a, b, bk } = await duo();
    const c = await user();
    await befriend(a, c);
    await befriend(b, c);
    await plan(c, bk);
    for (const u of [b, c]) await read(u, bk, 3);
    const r = await publish(a, bk);
    await d.addComment(b, r.id, { content: "B", spoilerAll: false });
    const fromC = await d.addComment(c, r.id, { content: "C", spoilerAll: false });
    const notes = await db.notification.findMany({ where: { commentId: fromC.id } });
    expect(notes.map((x) => x.userId).sort()).toEqual([a, b].sort());
    expect(await db.notification.count({ where: { userId: c, actorId: c } })).toBe(0);
  });

  it("non-lus: chapitre non lu ne compte pas, compte après lecture, remis à zéro à l'ouverture", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    const r = await publish(a, bk);
    await d.addComment(b, r.id, { content: "Réponse", spoilerAll: false });
    expect(await d.getChapterUnread(b, bk)).toEqual({ 3: 1 }); // ses propres réponses ne comptent pas
    expect(await d.getChapterUnread(a, bk)).toEqual({ 3: 1 });
    // Chapitre 5: A l'a lu, B non.
    await read(a, bk, 5);
    await publish(a, bk, 5);
    expect(await d.getChapterUnread(b, bk)).toEqual({ 3: 1 });
    expect(await d.markChapterThreadRead(b, bk, 5)).toBe(0); // chapitre non lu: rien n'est touché
    await read(b, bk, 5);
    expect(await d.getChapterUnread(b, bk)).toEqual({ 3: 1, 5: 1 });
    await d.markChapterThreadRead(b, bk, 3);
    expect(await d.getChapterUnread(b, bk)).toEqual({ 5: 1 });
  });

  it("avis retiré de la discussion: la pastille disparaît", async () => {
    const { a, b, bk } = await duo();
    await read(b, bk, 3);
    await publish(a, bk);
    await d.saveMyChapterReview(a, bk, 3, { rating: 4, content: "x", spoilerAll: false, visibility: "private" });
    expect(await d.getChapterUnread(b, bk)).toEqual({});
  });
});
