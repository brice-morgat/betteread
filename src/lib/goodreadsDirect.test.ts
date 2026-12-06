/**
 * Synchro faite par le serveur, sur une base SQLite jetable et un faux Goodreads (aucun réseau).
 */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-direct-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;

let db: typeof import("./db").db;
let server: typeof import("./goodreadsServerSync");
let session: typeof import("./goodreadsSession");
let ops: typeof import("./syncOps");
let lib: typeof import("./library");
let client: typeof import("./goodreadsClient");

beforeAll(async () => {
  vi.stubEnv("AUTH_SECRET", "secret-de-test");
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
  server = await import("./goodreadsServerSync");
  session = await import("./goodreadsSession");
  ops = await import("./syncOps");
  lib = await import("./library");
  client = await import("./goodreadsClient");
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

const SHELF: Record<string, string> = { "to-read": "to-read", "currently-reading": "currently-reading", read: "read" };

/** Un Goodreads minimal: une étagère, les trois écritures, et des cookies qui tournent. */
function fakeGoodreads(account: string, bookId: string) {
  const state = { shelf: "to-read", rating: 0, expired: false, ignoreWrites: false, challengeWrites: false, removed: false, truncated: false, review: "", unseen: false, saves: 0, actionId: "a".repeat(40) };
  const calls: { method: string; url: URL; body: string; headers: Record<string, string> }[] = [];
  const html = () =>
    state.removed || state.truncated
      ? `<title>Books (${state.truncated ? 1 : 0} books)</title><table id="books"></table>`
      : `<meta name="csrf-token" content="jeton-csrf" /><title>Books (1 book)</title><table id="books"><tr class="bookalike">
     <td class="field title"><a href="/book/show/${bookId}">Titre ${bookId}</a></td>
     <td class="field rating"><div class="stars" data-rating="${state.rating}"></div></td>
     <td class="field shelves"><a class="shelfLink">${state.shelf}</a></td></tr></table>`;

  const fetchImpl = (async (input: URL, init: RequestInit) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const body = String(init.body ?? "");
    calls.push({ method, url, body, headers: init.headers as Record<string, string> });
    const reply = (text: string, status = 200, headers: Record<string, string> = {}) => {
      const h = new Headers(headers);
      h.append("set-cookie", `_session_id=renouvele-${calls.length}; path=/`);
      return new Response(text, { status, headers: h });
    };
    if (state.expired) return reply("", 302, { location: "/user/sign_in" });
    if (method === "POST" && url.pathname === `/review/edit/${bookId}`) {
      if (state.challengeWrites) return reply("", 202, { "x-amzn-waf-action": "challenge" });
      const headers = init.headers as Record<string, string>;
      if (headers["Next-Action"] !== state.actionId) return reply("", 404);
      state.review = JSON.parse(body)[0].reviewText;
      state.saves++;
      return reply('0:{"a":1}\n1:{"legacyId":"123"}');
    }
    if (method === "POST") {
      if (state.challengeWrites) return reply("", 202, { "x-amzn-waf-action": "challenge" });
      if (!state.ignoreWrites) {
        if (url.pathname === "/shelf/add_to_shelf") state.shelf = SHELF[new URLSearchParams(body).get("name")!];
        if (url.pathname === `/review/rate/${bookId}`) state.rating = Number(url.searchParams.get("rating"));
      }
      return reply("{}");
    }
    // Comme le vrai site: l'accueil est soumis au contrôle anti-robot, pas la bibliothèque.
    if (url.pathname === "/") return reply("", 202, { "x-amzn-waf-action": "challenge" });
    if (url.pathname === "/review/list") return reply("", 302, { location: `/review/list/${account}` });
    if (url.pathname === `/review/list/${account}`) return reply(html());
    if (url.pathname === `/review/edit/${bookId}`) {
      const row = `0:{"readingSessions":[{"id":"s1","bookId":"kca://book/k"}],"userFormattedText":${JSON.stringify(state.review || null)},"initialPrivateNotes":""}`;
      return reply(
        `<script src="/_next/static/chunks/app/review/edit/page-abc.js"></script><script>self.__next_f.push(${JSON.stringify([1, row])})</script>`,
      );
    }
    if (url.pathname === "/_next/static/chunks/app/review/edit/page-abc.js") {
      return reply(`x.createServerReference)("${state.actionId}",n,void 0,m,"submitReviewFormAction")`);
    }
    if (url.pathname.startsWith("/book/isbn/")) return reply("", 302, { location: `/book/show/${bookId}-titre` });
    // Comme le vrai site: la fiche est soumise au contrôle anti-robot.
    if (url.pathname.startsWith("/book/show/")) return reply("", 202, { "x-amzn-waf-action": "challenge" });
    return reply("", 404);
  }) as unknown as typeof fetch;

  return { state, calls, deps: { fetch: fetchImpl, pause: async () => {} } };
}

let n = 0;
async function setup(link: { confirmed?: boolean } = {}) {
  const id = String(++n + 5000);
  const user = await db.user.create({ data: { email: `d${id}@test.local`, passwordHash: "x" } });
  const confirmed = link.confirmed ?? true;
  await db.syncLink.create({
    data: {
      userId: user.id,
      provider: "goodreads",
      tokenHash: `direct-${id}`,
      writeEnabled: true,
      goodreadsUserId: confirmed ? id : null,
      goodreadsUserConfirmed: confirmed,
    },
  });
  const goodreads = fakeGoodreads(id, id);
  const read = () => db.syncLink.findFirstOrThrow({ where: { userId: user.id } });
  const connect = () => server.saveSession(user.id, { _session_id: "abc" }, goodreads.deps);
  const allowWrites = () => db.syncLink.updateMany({ where: { userId: user.id }, data: { writeEnabled: true } });
  const bookId = async () =>
    (await db.externalRef.findUniqueOrThrow({ where: { provider_externalId: { provider: "goodreads", externalId: id } } }))
      .bookId;
  return { id, userId: user.id, goodreads, read, connect, allowWrites, bookId };
}

describe("session enregistrée", () => {
  it("est chiffrée, liée à l'utilisateur, et coupe l'écriture la première fois", async () => {
    const t = await setup();
    await t.connect();
    const link = await t.read();
    expect(link.writeEnabled).toBe(false);
    expect(link.encryptedAuth).not.toContain("renouvele");
    expect((await session.loadSession(t.userId))?.cookies._session_id).toMatch(/^renouvele-/);
    expect(session.decryptSession("quelqu-un-d-autre", link.encryptedAuth!)).toBeNull();

    await t.allowWrites();
    await t.connect(); // renouvellement: le choix de l'utilisateur reste
    expect((await t.read()).writeEnabled).toBe(true);
  });

  it("garde ce qui attendait avant la première connexion, sans l'envoyer tant que l'écriture est coupée", async () => {
    const t = await setup();
    const book = await db.book.create({ data: { title: "En attente", authors: "[]" } });
    await ops.enqueueRating(t.userId, book.id, 2);
    await t.connect();
    expect(await db.syncOp.count({ where: { userId: t.userId, status: "pending" } })).toBe(1);
    // Écriture coupée, nouvelle note: l'ancienne ne doit plus pouvoir partir.
    await ops.enqueueRating(t.userId, book.id, 3);
    expect(await db.syncOp.count({ where: { userId: t.userId } })).toBe(0);
  });

  it("est refusée si elle appartient à un autre compte que celui confirmé", async () => {
    const t = await setup();
    const other = fakeGoodreads("999", "999");
    await expect(server.saveSession(t.userId, { _session_id: "x" }, other.deps)).rejects.toMatchObject({ status: 409 });
    expect((await t.read()).encryptedAuth).toBeNull();
  });

  it("propose le compte sans rien importer tant qu'il n'est pas confirmé", async () => {
    const t = await setup({ confirmed: false });
    expect(await t.connect()).toMatchObject({ confirmed: false });
    expect(await t.read()).toMatchObject({ goodreadsUserId: t.id, goodreadsUserConfirmed: false });
    expect((await server.serverSync(t.userId, "full", t.goodreads.deps)).message).toMatch(/Confirmez/);
    expect(await db.shelfItem.count({ where: { shelf: { userId: t.userId } } })).toBe(0);
  });
});

describe("synchro directe", () => {
  it("importe la bibliothèque, puis envoie statut et note et les vérifie", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    expect(await server.serverSync(t.userId, "full", t.goodreads.deps)).toMatchObject({ ok: true });
    const book = await t.bookId();
    expect((await lib.getState(t.userId, book)).status).toBe("to-read");

    await lib.setStatus(t.userId, book, "read");
    await ops.enqueueShelve(t.userId, book, "read");
    await ops.enqueueRating(t.userId, book, 4.75);
    expect((await ops.pendingWork(t.userId)).requests).toEqual([]); // le navigateur n'a plus rien à faire

    const result = await server.serverSync(t.userId, "push", t.goodreads.deps);
    expect(result).toEqual({ ok: true, message: "2 changements envoyés", changed: true });
    expect(t.goodreads.state).toMatchObject({ shelf: "read", rating: 4.75 });
    const posts = t.goodreads.calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.url.pathname)).toEqual(["/shelf/add_to_shelf", `/review/rate/${t.id}`]);
    expect(posts[0].headers["X-CSRF-Token"]).toBe("jeton-csrf");
    expect(t.goodreads.calls.every((c) => c.url.origin === client.GOODREADS)).toBe(true);
  });

  it("ne dit pas «fait» si Goodreads n'affiche pas la valeur", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const book = await t.bookId();
    await ops.enqueueShelve(t.userId, book, "read");
    t.goodreads.state.ignoreWrites = true;
    expect((await server.serverSync(t.userId, "push", t.goodreads.deps)).ok).toBe(false);
    expect(await db.syncOp.findFirst({ where: { userId: t.userId } })).toMatchObject({ status: "failed" });
  });

  it("n'écrit rien tant que l'écriture est coupée", async () => {
    const t = await setup();
    await t.connect();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    await db.syncOp.create({
      data: { userId: t.userId, bookId: await t.bookId(), kind: "shelve", payload: '{"shelfName":"read"}' },
    });
    await server.serverSync(t.userId, "push", t.goodreads.deps);
    expect(t.goodreads.calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  it("envoie la progression", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect(await ops.enqueueProgress(t.userId, await t.bookId(), 40)).toBe(true);
    await server.serverSync(t.userId, "push", t.goodreads.deps);
    const post = t.goodreads.calls.find((c) => c.url.pathname === "/user_status.json")!;
    expect(Object.fromEntries(new URLSearchParams(post.body))).toMatchObject({ "user_status[percent]": "40" });
  });

  it("dit pourquoi un envoi bloqué par le contrôle anti-robot attend encore, sans insister", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    await ops.enqueueRating(t.userId, await t.bookId(), 2);
    t.goodreads.state.challengeWrites = true;
    expect((await server.serverSync(t.userId, "push", t.goodreads.deps)).message).toMatch(/bloqué l'écriture/);
    expect(t.goodreads.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    const op = await db.syncOp.findFirstOrThrow({ where: { userId: t.userId } });
    expect(op).toMatchObject({ status: "pending", error: expect.stringContaining("anti-robot") });
  });

  it("reprend un retour à une ancienne note fait sur Goodreads juste après un envoi", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    t.goodreads.state.rating = 0.25;
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const book = await t.bookId();
    const rating = async () =>
      (await db.review.findUniqueOrThrow({ where: { userId_bookId: { userId: t.userId, bookId: book } } })).rating;
    await db.review.update({ where: { userId_bookId: { userId: t.userId, bookId: book } }, data: { rating: 1 } });
    await ops.enqueueRating(t.userId, book, 1);
    await server.serverSync(t.userId, "push", t.goodreads.deps);

    t.goodreads.state.rating = 0.25; // modifié sur Goodreads
    expect(await server.serverSync(t.userId, "full", t.goodreads.deps)).toMatchObject({ changed: true });
    expect(await rating()).toBe(0.25);
  });

  it("espace les lectures automatiques et n'insiste pas après un échec", async () => {
    const t = await setup();
    await t.connect();
    const now = Date.now();
    const read = async (at: number) => {
      const before = t.goodreads.calls.length;
      await server.autoSync(t.userId, t.goodreads.deps, at);
      return t.goodreads.calls.length > before;
    };
    expect(await read(now)).toBe(true);
    expect(await read(now + 60_000)).toBe(false);
    t.goodreads.state.expired = true;
    expect(await read(now + server.AUTO_EVERY_MS)).toBe(true);
    expect(await read(now + server.AUTO_EVERY_MS * 3)).toBe(false);
  });

  it("trouve par l'ISBN un livre inconnu de Goodreads sans demander sa fiche", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    const book = await db.book.create({ data: { title: "Neuf", authors: "[]", isbn13: `978000000${t.id}` } });
    await ops.enqueueShelve(t.userId, book.id, "read");
    expect(await server.serverSync(t.userId, "push", t.goodreads.deps)).toMatchObject({ ok: true });
    expect(t.goodreads.state.shelf).toBe("read");
    expect(t.goodreads.calls.some((c) => c.url.pathname.startsWith("/book/show/"))).toBe(false);
  });

  it("retire le statut d'un livre enlevé de Goodreads, sans toucher à l'avis", async () => {
    const t = await setup();
    await t.connect();
    t.goodreads.state.rating = 4;
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const book = await t.bookId();

    t.goodreads.state.truncated = true; // lecture incomplète: rien n'est retiré
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect((await lib.getState(t.userId, book)).status).toBe("to-read");

    t.goodreads.state.truncated = false;
    t.goodreads.state.removed = true;
    expect(await server.serverSync(t.userId, "full", t.goodreads.deps)).toMatchObject({ changed: true });
    expect((await lib.getState(t.userId, book)).status).toBeNull();
    expect(await db.review.count({ where: { userId: t.userId, bookId: book } })).toBe(1);

    t.goodreads.state.removed = false; // remis sur Goodreads
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect((await lib.getState(t.userId, book)).status).toBe("to-read");
  });

  it("garde et signale un livre reclassé ici avant de voir son retrait", async () => {
    const t = await setup();
    await t.connect();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const book = await t.bookId();
    await lib.setStatus(t.userId, book, "read");
    t.goodreads.state.removed = true;
    expect((await server.serverSync(t.userId, "full", t.goodreads.deps)).message).toMatch(/à vérifier/);
    expect((await lib.getState(t.userId, book)).status).toBe("read");
  });

  /** Un livre lu, avec son statut déjà vu chez Goodreads. */
  async function readBook() {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    t.goodreads.state.shelf = "read";
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const book = await t.bookId();
    const age = () =>
      db.goodreadsSnapshot.findFirstOrThrow({ where: { userId: t.userId, bookId: book } }).then((s) =>
        db.goodreadsSnapshot.update({
          where: { id: s.id },
          data: { data: JSON.stringify({ ...JSON.parse(s.data), reviewAt: "2000-01-01T00:00:00.000Z" }) },
        }),
      );
    const local = async () => (await db.review.findUnique({ where: { userId_bookId: { userId: t.userId, bookId: book } } }))?.content;
    return { ...t, book, age, local };
  }

  it("envoie le texte de l'avis, le relit, et le retient comme dernier texte vu", async () => {
    const t = await readBook();
    await lib.setStatus(t.userId, t.book, "read");
    await db.review.create({ data: { userId: t.userId, bookId: t.book, rating: null, content: "Un très bon livre." } });
    await ops.enqueueReview(t.userId, t.book, "Un très bon livre.");
    expect(await server.serverSync(t.userId, "push", t.goodreads.deps)).toMatchObject({ ok: true, message: "1 changement envoyé" });
    expect(t.goodreads.state.review).toBe("Un très bon livre.");
    const snapshot = await db.goodreadsSnapshot.findFirstOrThrow({ where: { userId: t.userId, bookId: t.book } });
    expect(JSON.parse(snapshot.data).review).toBe("Un très bon livre.");
  });

  it("n'écrase jamais un avis Goodreads qu'il n'a pas vu", async () => {
    const t = await readBook();
    t.goodreads.state.review = "Mon avis écrit sur Goodreads";
    await ops.enqueueReview(t.userId, t.book, "Un autre texte écrit ici");
    const result = await server.serverSync(t.userId, "push", t.goodreads.deps);
    expect(result.ok).toBe(false);
    expect(t.goodreads.state).toMatchObject({ review: "Mon avis écrit sur Goodreads", saves: 0 });
    const snapshot = await db.goodreadsSnapshot.findFirstOrThrow({ where: { userId: t.userId, bookId: t.book } });
    expect(JSON.parse(snapshot.conflicts!).review).toMatchObject({ local: "Un autre texte écrit ici" });
  });

  it("n'envoie pas l'avis d'un livre qui n'est pas sur l'étagère Goodreads", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    const book = await db.book.create({ data: { title: "Hors étagère", authors: "[]", isbn13: `978222222${t.id}` } });
    await ops.enqueueReview(t.userId, book.id, "Texte");
    const result = await server.serverSync(t.userId, "push", t.goodreads.deps);
    expect(result.ok).toBe(false);
    expect(t.goodreads.state.saves).toBe(0);
  });

  it("n'insiste pas quand Goodreads bloque la sauvegarde de l'avis", async () => {
    const t = await readBook();
    await ops.enqueueReview(t.userId, t.book, "Texte");
    t.goodreads.state.challengeWrites = true;
    await server.serverSync(t.userId, "push", t.goodreads.deps);
    expect(await db.syncOp.findFirstOrThrow({ where: { userId: t.userId, kind: "review" } })).toMatchObject({ status: "pending" });
    expect(t.goodreads.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("reprend un avis écrit sur Goodreads, puis ses modifications, sans écraser une modification d'ici", async () => {
    const t = await readBook();
    t.goodreads.state.review = "Premier texte";
    await t.age();
    expect(await server.serverSync(t.userId, "full", t.goodreads.deps)).toMatchObject({ changed: true });
    expect(await t.local()).toBe("Premier texte");

    t.goodreads.state.review = "Texte modifié sur Goodreads";
    await t.age();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect(await t.local()).toBe("Texte modifié sur Goodreads");

    // Modifié des deux côtés: la version d'ici reste, le désaccord est signalé.
    await db.review.update({ where: { userId_bookId: { userId: t.userId, bookId: t.book } }, data: { content: "Version d'ici" } });
    t.goodreads.state.review = "Encore autre chose sur Goodreads";
    await t.age();
    expect((await server.serverSync(t.userId, "full", t.goodreads.deps)).message).toMatch(/avis différent/);
    expect(await t.local()).toBe("Version d'ici");
  });

  it("efface l'avis ici quand il est supprimé sur Goodreads, dès le bouton «Synchroniser»", async () => {
    const t = await readBook();
    t.goodreads.state.review = "Un avis";
    await t.age();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect(await t.local()).toBe("Un avis");

    t.goodreads.state.review = ""; // supprimé sur Goodreads
    expect((await server.serverSync(t.userId, "full", t.goodreads.deps)).ok).toBe(true); // relu au plus toutes les minutes
    await t.age();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect(await t.local()).toBeUndefined();
  });

  it("ne relit pas un avis déjà vu récemment", async () => {
    const t = await readBook();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    const before = t.goodreads.calls.filter((c) => c.url.pathname.startsWith("/review/edit/")).length;
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    expect(t.goodreads.calls.filter((c) => c.url.pathname.startsWith("/review/edit/")).length).toBe(before);
  });

  it("efface la session refusée et garde les changements en attente", async () => {
    const t = await setup();
    await t.connect();
    await t.allowWrites();
    await server.serverSync(t.userId, "full", t.goodreads.deps);
    await ops.enqueueShelve(t.userId, await t.bookId(), "read");
    t.goodreads.state.expired = true;
    expect((await server.serverSync(t.userId, "push", t.goodreads.deps)).ok).toBe(false);
    expect(await t.read()).toMatchObject({ encryptedAuth: null, status: "session-expired" });
    expect(await db.syncOp.count({ where: { userId: t.userId, status: "pending" } })).toBe(1);
  });
});

describe("client Goodreads", () => {
  it("n'envoie jamais les cookies hors de goodreads.com", async () => {
    const seen: string[] = [];
    const away = (async (url: URL) => {
      seen.push(url.href);
      return new Response("", { status: 302, headers: { location: "https://ailleurs.test/" } });
    }) as unknown as typeof fetch;
    await expect(new client.GoodreadsClient({ a: "b" }, away).get("/")).rejects.toThrow(/hors de Goodreads/);
    expect(seen).toEqual(["https://www.goodreads.com/"]);
  });
});
