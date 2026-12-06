import { describe, expect, it } from "vitest";
import { BADGES, emptyCounters, evaluateBadges } from "./badges";
import { challengeState, challengeValue, computeChallengeProgress, retryRange, suggestions, validateChallenge } from "./challenges";
import { buildDays, creditedPages, type GameSources } from "./days";
import { buildLedger } from "./ledger";
import { availableCriteria, rankRows, windowAround } from "./leaderboard";
import { addDays, diffDays, isoWeek, localDayKey, nextLocalMidnight, periodLabel, periodRange, shiftPeriod, splitByDay } from "./periods";
import { computeStreak } from "./streak";
import { applyDailyCaps, cumXp, levelFromXp, newPagesBeyond, sessionXp, titleForLevel } from "./xp";

const D = (iso: string) => new Date(iso);
const empty = (): GameSources => ({ sessions: [], chapters: [], finished: [], reviews: [], notes: [], challenges: [], dailyGoalMin: null });

describe("périodes Europe/Paris", () => {
  it("minuit local en hiver et en été", () => {
    expect(localDayKey(D("2026-12-06T22:59:59Z"))).toBe("2026-12-06");
    expect(localDayKey(D("2026-12-06T23:00:00Z"))).toBe("2026-12-07");
    expect(localDayKey(D("2026-06-30T21:59:59Z"))).toBe("2026-06-30");
    expect(localDayKey(D("2026-06-30T22:00:00Z"))).toBe("2026-07-01");
  });
  it("jours de 23 h (29 mars 2026) et de 25 h (25 octobre 2026)", () => {
    expect(nextLocalMidnight(D("2026-03-28T23:30:00Z")).toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(nextLocalMidnight(D("2026-10-24T22:30:00Z")).toISOString()).toBe("2026-10-25T23:00:00.000Z");
  });
  it("répartit une séance sur les jours traversés", () => {
    expect(splitByDay(D("2026-12-06T22:30:00Z"), 3600)).toEqual([{ day: "2026-12-06", seconds: 1800 }, { day: "2026-12-07", seconds: 1800 }]);
    expect(splitByDay(D("2026-03-29T00:30:00Z"), 3600)).toEqual([{ day: "2026-03-29", seconds: 3600 }]);
    const long = splitByDay(D("2026-10-24T20:00:00Z"), 100_000);
    expect(long).toHaveLength(3);
    expect(long.reduce((s, d) => s + d.seconds, 0)).toBe(100_000);
    expect(long[1]).toEqual({ day: "2026-10-25", seconds: 25 * 3600 });
  });
  it("semaines ISO 49 et 53", () => {
    expect(isoWeek("2026-12-06")).toEqual({ year: 2026, week: 49 });
    expect(isoWeek("2026-12-07")).toEqual({ year: 2026, week: 50 });
    expect(isoWeek("2026-12-31")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2025-12-29")).toEqual({ year: 2026, week: 1 });
    expect(isoWeek("2024-12-30")).toEqual({ year: 2025, week: 1 });
  });
  it("bornes de périodes et navigation", () => {
    expect(periodRange("week", "2026-12-06")).toEqual({ start: "2026-11-30", end: "2026-12-06", days: 7 });
    expect(periodRange("week", "2026-12-07")).toMatchObject({ start: "2026-12-07", end: "2026-12-13" });
    expect(periodRange("month", "2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29", days: 29 });
    expect(periodRange("year", "2026-06-01").days).toBe(365);
    expect(periodRange("week", shiftPeriod("week", "2026-11-30", -1))).toMatchObject({ start: "2026-11-23", end: "2026-11-29" });
    expect(shiftPeriod("month", "2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(diffDays("2026-03-29", "2026-03-30")).toBe(1);
    expect(periodLabel("week", "2026-12-06")).toBe("Semaine 49 · 30 nov. au 6 déc.");
    expect(periodLabel("month", "2026-12-06")).toBe("Décembre 2026");
  });
});

describe("séries", () => {
  const day = (n: number) => addDays("2026-12-01", n - 1);
  it("jours consécutifs, trou isolé rattrapé, deux trous rapprochés", () => {
    expect(computeStreak([1, 2, 3, 4, 5, 6, 7].map(day), day(7)).current).toBe(7);
    expect(computeStreak([1, 2, 4, 5].map(day), day(5))).toMatchObject({ current: 4, restUsed: 1, alive: true });
    expect(computeStreak([1, 3, 5].map(day), day(5))).toMatchObject({ current: 1, best: 2, restUsed: 0 });
  });
  it("deux jours manqués interrompent sans effacer la meilleure", () => {
    expect(computeStreak([1, 2, 3].map(day), day(6))).toMatchObject({ current: 0, best: 3, alive: false });
  });
  it("aujourd'hui non lu ne casse rien; grâce disponible ou non", () => {
    expect(computeStreak([day(4)], day(5)).alive).toBe(true);
    expect(computeStreak([day(3)], day(5)).alive).toBe(true);
    expect(computeStreak([1, 3].map(day), day(5)).alive).toBe(false);
  });
  it("vide, doublons, désordre, fin d'année et changement d'heure", () => {
    expect(computeStreak([], "2026-12-06")).toMatchObject({ current: 0, best: 0 });
    expect(computeStreak(["2026-12-31", "2027-01-01", "2026-12-31", "2026-12-30"], "2027-01-01").current).toBe(3);
    expect(computeStreak(["2026-03-30", "2026-03-28", "2026-03-29"], "2026-03-30").current).toBe(3);
  });
});

describe("XP, plafonds et niveaux", () => {
  const s = (durationSec: number, source = "timer", ageDays = 0) => ({
    durationSec, source, startedAt: D("2026-12-06T10:00:00Z"), createdAt: new Date(+D("2026-12-06T12:00:00Z") + ageDays * 86_400_000),
  });
  it("courbe et titres", () => {
    expect([1, 2, 3, 10, 50, 60].map(cumXp)).toEqual([0, 100, 280, 3780, 98980, 142780]);
    expect([0, 99, 100, 279, 280, 3779, 3780, -5].map(levelFromXp)).toEqual([1, 1, 2, 2, 3, 9, 10, 1]);
    for (let n = 2; n <= 100; n++) {
      expect(levelFromXp(cumXp(n))).toBe(n);
      expect(levelFromXp(cumXp(n) - 1)).toBe(n - 1);
    }
    expect([1, 4, 5, 10, 59, 60, 250].map(titleForLevel)).toEqual(["Feuilleteur", "Feuilleteur", "Marque-page", "Rat de bibliothèque", "Grand Bibliothécaire", "Boss des livres", "Boss des livres"]);
  });
  it("XP d'une séance", () => {
    expect(sessionXp(s(1800))).toBe(30);
    expect(sessionXp(s(59))).toBe(0);
    expect(sessionXp(s(14400))).toBe(120);
    expect(sessionXp(s(1800, "estimate"))).toBe(15);
    expect(sessionXp(s(1800, "manual", 8))).toBe(0);
    expect(sessionXp(s(1800, "manual", 7))).toBe(30);
  });
  it("pages nouvelles et pages plausibles", () => {
    expect([newPagesBeyond(10, 30, 0), newPagesBeyond(10, 30, 25), newPagesBeyond(10, 30, 30), newPagesBeyond(10, 30, 50), newPagesBeyond(30, 10, 0), newPagesBeyond(null, 10, 0)]).toEqual([20, 5, 0, 0, 0, 0]);
    expect(creditedPages({ durationSec: 300, startPage: 0, endPage: 30 })).toBe(17);
    expect(creditedPages({ durationSec: 1800, pages: 10 })).toBe(10);
    expect(creditedPages({ durationSec: 60, pages: null })).toBe(0);
  });
  const ev = (kind: string, rawXp: number, at: number, day = "2026-12-06") => ({ kind: kind as never, rawXp, at, localDay: day, refKey: `${kind}:${at}`, label: "" });
  it("plafonds du jour dans l'ordre chronologique", () => {
    const sum = (list: { xp: number }[]) => list.reduce((t, e) => t + e.xp, 0);
    expect(sum(applyDailyCaps([ev("time", 130, 1), ev("pages", 30, 2), ev("chapter", 40, 3), ev("note", 10, 4)]))).toBe(200);
    const capped = applyDailyCaps([ev("time", 100, 1), ev("pages", 30, 2), ev("chapter", 40, 3), ev("note", 10, 4)]);
    expect(sum(capped)).toBe(180);
    const full = [ev("time", 120, 1), ev("pages", 40, 2), ev("chapter", 50, 3), ev("note", 10, 4)];
    const out = applyDailyCaps(full);
    expect(sum(out)).toBe(200);
    expect(out.map((e) => e.xp)).toEqual([120, 40, 40, 0]);
    expect(applyDailyCaps([...full].reverse())).toEqual(out);
    expect(applyDailyCaps(full)).toEqual(applyDailyCaps(full));
    const finishes = applyDailyCaps([1, 2, 3, 4].map((i) => ev("finish", 60, i)));
    expect(finishes.map((e) => e.xp)).toEqual([60, 60, 60, 0]);
    expect(sum(applyDailyCaps([...full, ev("badge", 50, 9)]))).toBe(250);
  });
  it("un nouveau jour remet les plafonds à zéro (minuit Paris)", () => {
    const src = empty();
    src.sessions = [
      { id: "a", bookId: null, startedAt: D("2026-12-06T20:00:00Z"), durationSec: 7200, source: "timer", createdAt: D("2026-12-06T23:00:00Z") },
      { id: "b", bookId: null, startedAt: D("2026-12-06T23:00:00Z"), durationSec: 7200, source: "timer", createdAt: D("2026-12-07T01:00:00Z") },
    ];
    const l = buildLedger(src, "2026-12-07");
    expect(l.events.filter((e) => e.kind === "time").map((e) => [e.localDay, e.xp])).toEqual([["2026-12-06", 120], ["2026-12-07", 120]]);
  });
});

describe("registre recalculable", () => {
  const src = (): GameSources => ({
    ...empty(),
    sessions: [
      { id: "s1", bookId: "b", startedAt: D("2026-12-01T18:00:00Z"), durationSec: 3600, source: "timer", createdAt: D("2026-12-01T19:00:00Z"), startPage: 0, endPage: 50 },
      { id: "s2", bookId: "b", startedAt: D("2026-12-02T18:00:00Z"), durationSec: 3600, source: "timer", createdAt: D("2026-12-02T19:00:00Z"), startPage: 20, endPage: 60 },
    ],
    chapters: [{ bookId: "b", chapter: 1, readAt: D("2026-12-01T19:00:00Z") }],
    finished: [
      { bookId: "b", addedAt: D("2026-12-02T19:00:00Z"), finishedAt: D("2026-12-02T19:00:00Z"), pageCount: 320, inApp: true },
      { bookId: "old", addedAt: D("2026-01-01T00:00:00Z"), finishedAt: D("2025-05-01T00:00:00Z"), pageCount: 100, inApp: false },
    ],
    reviews: [{ bookId: "b", length: 139, createdAt: D("2026-12-02T20:00:00Z") }, { bookId: "c", length: 140, createdAt: D("2026-12-02T20:00:00Z") }],
  });
  it("même sources, même registre, même total (idempotent)", () => {
    const a = buildLedger(src(), "2026-12-06"), b = buildLedger(src(), "2026-12-06");
    expect(b).toEqual(a);
    const keys = a.events.map((e) => e.refKey);
    expect(new Set(keys).size).toBe(keys.length);
    const pages = a.events.filter((e) => e.kind === "pages").map((e) => e.rawXp);
    expect(pages).toEqual([10, 2]); // 50 pages puis 10 nouvelles seulement
    expect(a.events.find((e) => e.kind === "finish")!.xp).toBe(82);
    expect(a.events.find((e) => e.kind === "legacy")!.xp).toBe(5);
    expect(a.events.filter((e) => e.kind === "review")).toHaveLength(1);
    expect(a.earned.map((e) => e.code)).toEqual(expect.arrayContaining(["first-session", "first-book", "first-review"]));
  });
  it("un événement rejoué (doublon) ne compte qu'une fois", () => {
    const s = src();
    s.chapters.push({ ...s.chapters[0] });
    expect(buildLedger(s, "2026-12-06").totalXp).toBe(buildLedger(src(), "2026-12-06").totalXp);
  });
});

describe("badges", () => {
  it("21 badges et conditions sur compteurs", () => {
    expect(BADGES).toHaveLength(21);
    expect(evaluateBadges(emptyCounters())).toEqual([]);
    expect(evaluateBadges({ ...emptyCounters(), sessions: 1 })).toEqual(["first-session"]);
    const time = evaluateBadges({ ...emptyCounters(), seconds: 36_000 });
    expect(time).toContain("time-10h");
    expect(time).not.toContain("time-50h");
    expect(evaluateBadges({ ...emptyCounters(), bestStreak: 7 })).toContain("streak-7");
    expect(evaluateBadges({ ...emptyCounters(), books: 9 })).not.toContain("books-10");
    expect(evaluateBadges({ ...emptyCounters(), sessions: 1 }, ["first-session"])).toEqual([]);
    expect(evaluateBadges({ ...emptyCounters(), genres: 5 })).toEqual([]);
  });
});

describe("défis", () => {
  const c = { metric: "minutes", target: 180, dailyMin: null, periodKind: "week", startDay: "2026-11-30", endDay: "2026-12-06" };
  it("progression non plafonnée en texte, plafonnée pour la barre", () => {
    expect(computeChallengeProgress(c, 114, "2026-12-03")).toMatchObject({ percent: 63, barPercent: 63, remaining: 66 });
    expect(computeChallengeProgress(c, 180, "2026-12-03")).toMatchObject({ percent: 100, reached: true });
    expect(computeChallengeProgress(c, 181, "2026-12-03")).toMatchObject({ percent: 100, barPercent: 100 });
    expect(computeChallengeProgress({ ...c, target: 1000 }, 996, "2026-12-03").percent).toBe(99);
  });
  it("jours avec minimum: 19 min 59 s ne compte pas", () => {
    const src = empty();
    src.sessions = [
      { id: "a", bookId: null, startedAt: D("2026-12-01T10:00:00Z"), durationSec: 1199, source: "timer", createdAt: D("2026-12-01T11:00:00Z") },
      { id: "b", bookId: null, startedAt: D("2026-12-02T10:00:00Z"), durationSec: 1200, source: "timer", createdAt: D("2026-12-02T11:00:00Z") },
    ];
    expect(challengeValue({ metric: "dayswithmin", dailyMin: 20, startDay: "2026-11-30", endDay: "2026-12-06" }, buildDays(src))).toBe(1);
  });
  it("états: à venir, en cours, réussi figé, pas cette fois", () => {
    expect(challengeState(c, 0, "2026-11-29")).toBe("upcoming");
    expect(challengeState(c, 10, "2026-12-01")).toBe("active");
    expect(challengeState(c, 200, "2026-12-20")).toBe("succeeded");
    expect(challengeState(c, 10, "2026-12-07")).toBe("missed");
    expect(challengeState({ ...c, doneAt: D("2026-12-02T10:00:00Z") }, 3, "2026-12-07")).toBe("succeeded");
    expect(retryRange(c, "2026-12-07")).toEqual({ startDay: "2026-12-07", endDay: "2026-12-13" });
    expect(retryRange(c, "2026-12-20")).toEqual({ startDay: "2026-12-14", endDay: "2026-12-20" });
  });
  it("bornes de création", () => {
    const base = { metric: "books", target: 1, periodKind: "month", startDay: "2026-12-01", endDay: "2026-12-31" };
    expect(validateChallenge(base, "2026-12-02", 0)).toBeNull();
    expect(validateChallenge({ ...base, target: 0 }, "2026-12-02", 0)).not.toBeNull();
    expect(validateChallenge({ ...base, target: 366 }, "2026-12-02", 0)).not.toBeNull();
    expect(validateChallenge({ ...base, endDay: "2026-11-30" }, "2026-12-02", 0)).not.toBeNull();
    expect(validateChallenge({ ...base, periodKind: "custom", endDay: "2028-01-01" }, "2026-12-02", 0)).not.toBeNull();
    expect(validateChallenge({ ...base, metric: "dayswithmin", target: 5 }, "2026-12-02", 0)).not.toBeNull();
    expect(validateChallenge(base, "2026-12-02", 10)).toMatch(/archive/);
  });
  it("suggestions: dimanche vise la semaine suivante, lundi 0 h 30 Paris la semaine en cours", () => {
    const week = (today: string) => suggestions(today).find((s) => s.key === "week3h")!;
    expect(week("2026-12-06")).toMatchObject({ startDay: "2026-12-07", endDay: "2026-12-13" });
    expect(week(localDayKey(D("2026-12-06T23:30:00Z")))).toMatchObject({ startDay: "2026-12-07" });
    expect(suggestions("2026-12-06").every((s) => validateChallenge(s, "2026-12-06", 0) === null)).toBe(true);
  });
});

describe("classement", () => {
  const row = (alias: string, value: number, secondary = 0, me = false) => ({ key: alias, alias, value, secondary, me });
  it("rangs avec ex æquo, zéro sans rang", () => {
    expect(rankRows([row("a", 10), row("b", 8), row("c", 8), row("d", 5)]).map((r) => r.rank)).toEqual([1, 2, 2, 4]);
    expect(rankRows([row("a", 3), row("b", 3)]).map((r) => [r.rank, r.tie])).toEqual([[1, true], [1, true]]);
    expect(rankRows([row("a", 0), row("b", 2)]).map((r) => r.rank)).toEqual([1, null]);
  });
  it("ex æquo: critère secondaire puis alias, le viewer n'est pas favorisé", () => {
    expect(rankRows([row("Zoé", 5, 1, true), row("léa", 5, 1), row("Marc", 5, 2)]).map((r) => r.alias)).toEqual(["Marc", "léa", "Zoé"]);
  });
  it("fenêtre autour de moi", () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ i }));
    expect(windowAround(rows.slice(0, 12), 3)).toHaveLength(12);
    expect(windowAround(rows, 1)).toHaveLength(20);
    const mid = windowAround(rows, 86);
    expect(mid).toHaveLength(27);
    expect(windowAround(rows, 119).slice(20)).toHaveLength(4);
    expect(availableCriteria(false)).toEqual(["books", "xp"]);
    expect(availableCriteria(true)).toHaveLength(4);
  });
});
