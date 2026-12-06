/** Défis et classement sur une base SQLite jetable (migrations rejouées). */
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "betterread-game-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").split(path.sep).join("/")}`;

let db: typeof import("../db").db;
let g: typeof import("./gameDb");

beforeAll(async () => {
  ({ db } = await import("../db"));
  const root = path.resolve(process.cwd(), "prisma/migrations");
  for (const name of fs.readdirSync(root).sort()) {
    const file = path.join(root, name, "migration.sql");
    if (!fs.existsSync(file)) continue;
    const sql = fs.readFileSync(file, "utf8").replace(/^\s*--.*$/gm, "");
    for (const statement of sql.split(";").map((s) => s.trim())) if (statement) await db.$executeRawUnsafe(statement);
  }
  g = await import("./gameDb");
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

const NOW = new Date("2026-12-03T12:00:00Z"); // jeudi, semaine 49
let n = 0;
async function user(handle: string, game?: { rankOptIn: boolean; enabled?: boolean }) {
  const u = await db.user.create({ data: { email: `${handle}${++n}@test.local`, passwordHash: "x", handle: `${handle}${n}` } });
  if (game) await db.gameProfile.create({ data: { userId: u.id, enabled: game.enabled ?? true, rankOptIn: game.rankOptIn } });
  return u;
}
const befriend = (a: string, b: string) => {
  const [low, high] = a < b ? [a, b] : [b, a];
  return db.friendship.create({ data: { userLowId: low, userHighId: high, requestedById: a } });
};
const read = (userId: string, startedAt: string, minutes: number) =>
  db.readingSession.create({ data: { userId, startedAt: new Date(startedAt), durationSec: minutes * 60, localDay: startedAt.slice(0, 10), source: "timer", createdAt: new Date(startedAt) } });
const week = { metric: "minutes", target: 60, periodKind: "week", startDay: "2026-11-30", endDay: "2026-12-06" };

describe("défis personnels", () => {
  it("création, réussite figée à la lecture, réessayer, limite de 10", async () => {
    const u = await user("solo");
    const c = await g.createChallenge(u.id, week, NOW);
    expect(c.title).toBe("1 h de lecture cette semaine");
    let [view] = await g.listChallenges(u.id, NOW);
    expect(view.progress.state).toBe("active");
    const s = await read(u.id, "2026-12-01T18:00:00Z", 70);
    [view] = await g.listChallenges(u.id, NOW);
    expect(view.progress).toMatchObject({ state: "succeeded", value: 70 });
    await db.readingSession.delete({ where: { id: s.id } });
    [view] = await g.listChallenges(u.id, NOW);
    expect(view.progress.state).toBe("succeeded");
    const ledger = await g.getLedger(u.id, NOW);
    expect(ledger.events.some((e) => e.kind === "challenge" && e.xp === 25)).toBe(true);
    const later = new Date("2026-12-08T12:00:00Z");
    const retry = await g.retryChallenge(u.id, c.id, later);
    expect(retry).toMatchObject({ startDay: "2026-12-07", endDay: "2026-12-13" });
    for (let i = 0; i < 9; i++) await g.createChallenge(u.id, { ...week, target: 61 + i }, NOW);
    await expect(g.createChallenge(u.id, { ...week, target: 99 }, NOW)).rejects.toThrow(/archive/);
  });
  it("seul le propriétaire supprime", async () => {
    const a = await user("own"), b = await user("other");
    const c = await g.createChallenge(a.id, week, NOW);
    await g.deleteChallenge(b.id, c.id);
    expect(await db.challenge.count({ where: { id: c.id } })).toBe(1);
    await g.deleteChallenge(a.id, c.id);
    expect(await db.challengeMember.count({ where: { challengeId: c.id } })).toBe(0);
  });
});

describe("défis entre amis", () => {
  it("invitation d'amis seulement, 10 participants max, accepter, progression partagée", async () => {
    const a = await user("lea", { rankOptIn: true }), b = await user("marc", { rankOptIn: true }), stranger = await user("x");
    await befriend(a.id, b.id);
    await expect(g.createChallenge(a.id, { ...week, scope: "friends", memberIds: [stranger.id] }, NOW)).rejects.toThrow(/amis/);
    const many = Array.from({ length: 10 }, (_, i) => `fake${i}`);
    await expect(g.createChallenge(a.id, { ...week, scope: "friends", memberIds: many }, NOW)).rejects.toThrow(/10 participants/);
    const c = await g.createChallenge(a.id, { ...week, scope: "friends", memberIds: [b.id] }, NOW);
    let [invite] = await g.listChallenges(b.id, NOW);
    expect(invite.status).toBe("invited");
    await g.respondChallenge(b.id, c.id, "accept", NOW);
    await read(b.id, "2026-12-02T18:00:00Z", 30);
    const [view] = await g.listChallenges(a.id, NOW);
    expect(view.members.map((m) => [m.alias.startsWith("marc"), m.percent])).toEqual([[true, 50], [false, 0]]);
    expect(JSON.stringify(view)).not.toContain("@test.local");
    await g.respondChallenge(b.id, c.id, "leave", NOW);
    [invite] = await g.listChallenges(a.id, NOW);
    expect(invite.members).toHaveLength(1);
  });
});

describe("classement", () => {
  it("opt-in requis, non-ami et ami non inscrit absents, ex æquo, ma ligne", async () => {
    const me = await user("moi", { rankOptIn: true });
    const f1 = await user("zoe", { rankOptIn: true }), f2 = await user("sam", { rankOptIn: true });
    const shy = await user("shy", { rankOptIn: false }), stranger = await user("loin", { rankOptIn: true });
    for (const f of [f1, f2, shy]) await befriend(me.id, f.id);
    await read(me.id, "2026-12-01T10:00:00Z", 30);
    await read(f1.id, "2026-12-01T10:00:00Z", 60);
    await read(f2.id, "2026-12-02T10:00:00Z", 60);
    await read(shy.id, "2026-12-02T10:00:00Z", 90);
    await read(stranger.id, "2026-12-02T10:00:00Z", 90);
    const board = await g.getLeaderboard(me.id, "time", "week", "2026-12-03");
    expect(board.rows.map((r) => [r.rank, r.tie, r.me])).toEqual([[1, true, false], [1, true, false], [3, false, true]]);
    expect(board.me).toMatchObject({ rank: 3, value: 1800 });
    expect(JSON.stringify(board)).not.toContain(shy.id);
    expect(JSON.stringify(board)).not.toMatch(/shy|loin|@test/);
    const past = await g.getLeaderboard(me.id, "time", "week", "2026-11-23");
    expect(past.rows.every((r) => r.rank === null)).toBe(true);
    await expect(g.getLeaderboard(shy.id, "time", "week", "2026-12-03")).rejects.toMatchObject({ code: "optin-required" });
    await g.setGameSettings(f1.id, { enabled: false });
    const after = await g.getLeaderboard(me.id, "books", "week", "2026-12-04");
    expect(after.rows).toHaveLength(2);
  });
});
