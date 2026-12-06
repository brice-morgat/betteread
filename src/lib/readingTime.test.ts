import { describe, expect, it } from "vitest";
import { dailyTotals, levelFromXp, periodBounds, readingBreakdown, splitDays, trimOverlap } from "./readingTime";

const row = (minute: number, duration: number) => ({ startedAt: new Date(minute * 60000), durationSec: duration * 60 });
describe("Séances de lecture", () => {
  it("conserve le plus long intervalle disponible", () => {
    expect(trimOverlap(row(10, 40), [row(22, 3), row(15, 5)])).toEqual(row(25, 25));
    expect(trimOverlap(row(10, 1), [row(0, 20)])).toBeNull();
  });
  it("répartit le temps au minuit local, même au changement d’heure", () => {
    expect(splitDays({ startedAt: new Date("2026-03-29T21:59:00Z"), durationSec: 180 })).toEqual([
      { day: "2026-03-29", seconds: 60 }, { day: "2026-03-30", seconds: 120 },
    ]);
  });
  it("borne le classement manuel et exclut une saisie ancienne", () => {
    const start = new Date("2026-12-01T10:00:00Z");
    const result = dailyTotals([0, 1].map((n) => ({
      startedAt: start, durationSec: 14400, source: "manual", createdAt: new Date(+start + n * 9 * 86400000),
    }))).get("2026-12-01");
    expect(result).toEqual({ seconds: 28800, manual: 10800, timer: 0, xp: 120 });
  });
  it("calcule les périodes et les seuils de niveau", () => {
    expect(periodBounds("2027-01-01", "week")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect([0, 99, 100, 280].map(levelFromXp)).toEqual([1,1,2,3]);
  });
  it("cumule par livre et isole la lecture libre sur les jours de la période", () => {
    const book = { bookId: "roman", book: { title: "Dune" } };
    const rows = [
      { ...book, startedAt: new Date("2026-03-29T21:59:30Z"), durationSec: 90 },
      { ...book, startedAt: new Date("2026-03-30T08:00:00Z"), durationSec: 180 },
      { bookId: null, book: null, startedAt: new Date("2026-03-30T09:00:00Z"), durationSec: 120 },
      { ...book, startedAt: new Date("2026-03-31T08:00:00Z"), durationSec: 240 },
    ];
    expect(readingBreakdown(rows, { start: "2026-03-30", end: "2026-03-30" })).toEqual([
      { bookId: "roman", title: "Dune", seconds: 240 },
      { bookId: null, title: "Lecture libre", seconds: 120 },
    ]);
  });
});
