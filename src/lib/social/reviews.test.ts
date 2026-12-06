/** Avis partagés et réponses (lot 2) sur une base SQLite jetable. */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// http.ts importe la session NextAuth: inutile ici (les fonctions reçoivent l'identifiant).
vi.mock("@/auth", () => ({ auth: async () => null }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-reviews-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("../db").db;
let r: typeof import("./reviews");
let notes: typeof import("../notes");
let lib: typeof import("../library");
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
  r = await import("./reviews");
  notes = await import("../notes");
  lib = await import("../library");
  importer = await import("../importGoodreads");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

let n = 0;
const user = async (handle: string | null = `u${++n}`) =>
  (await db.user.create({ data: { email: `rev${++n}@test.local`, passwordHash: "x", handle } })).id;
const book = async () => (await db.book.create({ data: { title: `Livre ${++n}`, authors: JSON.stringify([`Auteur ${n}`]) } })).id;
const befriend = async (a: string, b: string) => {
  const [userLowId, userHighId] = a < b ? [a, b] : [b, a];
  await db.friendship.create({ data: { userLowId, userHighId, requestedById: a } });
};
/** A partage un avis sur un livre; B est ami, C est un tiers. */
async function scene(content = "Très bon, ||la fin||.") {
  const [a, b, c, bookId] = [await user(), await user(), await user(), await book()];
  await befriend(a, b);
  await notes.saveReview(a, bookId, { rating: 4, content });
  return { a, b, c, bookId };
}
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number }) => e.status ?? 500);

describe("visibilité des avis", () => {
  it("privé: invisible pour l'ami et le tiers; partagé: visible des seuls amis", async () => {
    const { a, b, c, bookId } = await scene();
    expect((await r.listFriendReviews(b, bookId)).items).toEqual([]);
    expect((await r.listFriendReviews(c, bookId)).items).toEqual([]);
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    expect(await status(r.listReviewComments(b, review.id))).toBe(404);

    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    expect((await r.listFriendReviews(b, bookId)).items.map((i) => i.author.id)).toEqual([a]);
    expect((await r.listFriendReviews(c, bookId)).items).toEqual([]);
    expect(await status(r.listReviewComments(c, review.id))).toBe(404);
    expect(await status(r.addReviewComment(c, review.id, { content: "Coucou" }))).toBe(404);
  });

  it("blocage: l'avis partagé disparaît", async () => {
    const { a, b, bookId } = await scene();
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    await db.block.create({ data: { blockerId: a, blockedId: b } });
    expect((await r.listFriendReviews(b, bookId)).items).toEqual([]);
  });

  it("texte replié avant la fin du livre, sauf reveal; spoilerAll reste replié jusqu'à la fin", async () => {
    const { a, b, bookId } = await scene();
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    let [item] = (await r.listFriendReviews(b, bookId)).items;
    expect([item.content, item.locked, item.rating]).toEqual([null, true, 4]);
    [item] = (await r.listFriendReviews(b, bookId, { reveal: true })).items;
    expect([item.content, item.locked]).toEqual(["Très bon, ||la fin||.", false]);

    await r.setReviewSharing(a, bookId, { visibility: "friends", spoilerAll: true });
    [item] = (await r.listFriendReviews(b, bookId, { reveal: true })).items;
    expect([item.content, item.locked, item.spoilerAll]).toEqual([null, true, true]);

    await lib.setStatus(b, bookId, "read");
    [item] = (await r.listFriendReviews(b, bookId)).items;
    expect([item.content, item.locked]).toEqual(["Très bon, ||la fin||.", false]);
  });

  it("partage: 404 sans avis, 409 avis vide, 400 sans pseudo", async () => {
    const a = await user();
    const bookId = await book();
    expect(await status(r.setReviewSharing(a, bookId, { visibility: "friends" }))).toBe(404);
    await db.review.create({ data: { userId: a, bookId, content: "", rating: null } });
    expect(await status(r.setReviewSharing(a, bookId, { visibility: "friends" }))).toBe(409);
    const anon = await user(null);
    await notes.saveReview(anon, bookId, { rating: 3, content: "" });
    expect(await status(r.setReviewSharing(anon, bookId, { visibility: "friends" }))).toBe(400);
  });
});

describe("Goodreads: rien ne change", () => {
  it("le partage ne crée aucune SyncOp; saveReview et l'import ne touchent pas visibility/spoilerAll", async () => {
    const { a, bookId } = await scene();
    const ops = await db.syncOp.count();
    await r.setReviewSharing(a, bookId, { visibility: "friends", spoilerAll: true });
    expect(await db.syncOp.count()).toBe(ops);

    await notes.saveReview(a, bookId, { rating: 5, content: "Modifié" });
    const after = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    expect([after.visibility, after.spoilerAll, after.content]).toEqual(["friends", true, "Modifié"]);

    const row = (bookTitle: string) => ({
      goodreadsId: `gr-${a}`,
      title: bookTitle,
      authors: ["Auteur import"],
      rating: 2,
      status: "read" as const,
      customShelves: [],
      review: "Texte Goodreads",
      privateNotes: "",
    });
    const t = `Importé ${a}`;
    await importer.importGoodreadsRows(a, [row(t)]);
    const imported = await db.review.findFirstOrThrow({ where: { userId: a, book: { title: t } } });
    expect([imported.visibility, imported.spoilerAll]).toEqual(["private", false]);
    await r.setReviewSharing(a, imported.bookId, { visibility: "friends", spoilerAll: true });
    await importer.importGoodreadsRows(a, [{ ...row(t), rating: 3 }]);
    const again = await db.review.findUniqueOrThrow({ where: { id: imported.id } });
    expect([again.visibility, again.spoilerAll]).toEqual(["friends", true]);
  });

  it("un avis vidé qui a des réponses est conservé et repasse privé; sans réponse il est supprimé", async () => {
    const { a, b, bookId } = await scene();
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    await r.addReviewComment(b, review.id, { content: "D'accord" });
    await notes.saveReview(a, bookId, { rating: null, content: "" });
    const kept = await db.review.findUniqueOrThrow({ where: { id: review.id } });
    expect([kept.visibility, kept.content, kept.rating]).toEqual(["private", "", null]);
    expect(await db.comment.count({ where: { reviewId: review.id } })).toBe(1);

    const other = await scene();
    await notes.saveReview(other.a, other.bookId, { rating: null, content: "" });
    expect(await db.review.count({ where: { userId: other.a, bookId: other.bookId } })).toBe(0);
  });
});

describe("réponses et notifications", () => {
  it("notifications de partage créées une seule fois, sans texte", async () => {
    const { a, b, bookId } = await scene();
    const d = await user();
    await befriend(a, d);
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    await r.setReviewSharing(a, bookId, { visibility: "private" });
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const rows = await db.notification.findMany({ where: { actorId: a, kind: "review_shared" } });
    expect(rows.map((x) => x.userId).sort()).toEqual([b, d].sort());
    expect(await db.activity.count({ where: { userId: a, kind: "review_shared" } })).toBe(1);
    expect(Object.keys(rows[0])).not.toContain("content");
  });

  it("réponse: notifie l'auteur et les participants, jamais soi, jamais un inconnu de l'auteur de la réponse", async () => {
    const { a, b, bookId } = await scene();
    const d = await user();
    const e = await user(); // ami de A seulement: ne connaît pas B
    await befriend(a, d);
    await befriend(b, d);
    await befriend(a, e);
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    const first = await r.addReviewComment(d, review.id, { content: "Premier" });
    await r.addReviewComment(e, review.id, { content: "Moi aussi" });
    await db.notification.deleteMany({ where: { reviewId: review.id, kind: "review_comment" } });

    await r.addReviewComment(b, review.id, { content: "Réponse", parentId: first.id });
    const to = (await db.notification.findMany({ where: { actorId: b, kind: "review_comment" } })).map((x) => x.userId).sort();
    expect(to).toEqual([a, d].sort());

    // E ne voit pas la réponse de B (pas amis); A voit tout.
    const seenByE = (await r.listReviewComments(e, review.id)).items.map((c) => c.author.id);
    expect(seenByE).not.toContain(b);
    expect((await r.listReviewComments(a, review.id)).total).toBe(3);
    const mention = (await r.listReviewComments(a, review.id)).items.find((c) => c.author.id === b);
    expect(mention?.replyTo).toBe(await db.user.findUniqueOrThrow({ where: { id: d } }).then((u) => u.handle));
  });

  it("texte des réponses replié avant la fin du livre (sauf les siennes et pour l'auteur de l'avis)", async () => {
    const { a, b, bookId } = await scene();
    const d = await user();
    await befriend(a, d);
    await befriend(b, d);
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    await r.addReviewComment(d, review.id, { content: "Quelle fin" });
    await r.addReviewComment(b, review.id, { content: "Pas encore fini" });
    const forB = (await r.listReviewComments(b, review.id)).items;
    expect(forB.find((c) => c.author.id === d)?.content).toBeNull();
    expect(forB.find((c) => c.author.id === b)?.content).toBe("Pas encore fini");
    expect((await r.listReviewComments(b, review.id, { reveal: true })).items.every((c) => c.content !== null)).toBe(true);
    expect((await r.listReviewComments(a, review.id)).items.every((c) => c.content !== null)).toBe(true);
  });

  it("répondre à un avis dépublié: 404; réponses conservées mais invisibles pour l'ami", async () => {
    const { a, b, bookId } = await scene();
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    await r.addReviewComment(b, review.id, { content: "Bien vu" });
    await r.setReviewSharing(a, bookId, { visibility: "private" });
    expect(await status(r.addReviewComment(b, review.id, { content: "Encore" }))).toBe(404);
    expect(await status(r.listReviewComments(b, review.id))).toBe(404);
    expect((await r.listReviewComments(a, review.id)).total).toBe(1);
  });

  it("édition et suppression: seulement les siennes; suppression douce si réponses", async () => {
    const { a, b, bookId } = await scene();
    await r.setReviewSharing(a, bookId, { visibility: "friends" });
    const review = await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: a, bookId } } });
    const mine = await r.addReviewComment(b, review.id, { content: "Avant" });
    expect(await status(r.editComment(a, mine.id, { content: "Piraté" }))).toBe(404);
    expect(await status(r.deleteComment(a, mine.id))).toBe(404);
    await r.editComment(b, mine.id, { content: "Après" });
    expect((await db.comment.findUniqueOrThrow({ where: { id: mine.id } })).content).toBe("Après");
    expect(await status(r.addReviewComment(b, review.id, { content: "   " }))).toBe(400);

    const reply = await r.addReviewComment(a, review.id, { content: "Merci", parentId: mine.id });
    expect(await r.deleteComment(b, mine.id)).toEqual({ deleted: "soft" });
    const soft = (await r.listReviewComments(a, review.id)).items.find((c) => c.id === mine.id);
    expect([soft?.deleted, soft?.content]).toEqual([true, null]);
    expect(await r.deleteComment(a, reply.id)).toEqual({ deleted: "hard" });
    expect(await db.comment.count({ where: { id: reply.id } })).toBe(0);
    expect(await db.notification.count({ where: { commentId: reply.id } })).toBe(0);
  });
});
