import { describe, expect, it } from "vitest";
import { computeGoalProgress, countReadInYear, currentYear, paceLabel, progressText, yearOf } from "./goals";
import { goalInput } from "./schemas";

const utc = (iso: string) => new Date(iso);
const none = { counted: 0, undated: 0 };

describe("année dans le fuseau de Paris", () => {
  it("31 décembre 23:59:59 à Paris reste 2026, 1er janvier 00:00:00 à Paris passe à 2027", () => {
    expect(yearOf(utc("2026-12-31T22:59:59Z"))).toBe(2026); // 23:59:59 UTC+1
    expect(yearOf(utc("2026-12-31T23:00:00Z"))).toBe(2027); // 00:00:00 UTC+1
  });

  it("23:30 UTC le 31 décembre = 00:30 à Paris: 2027", () => {
    expect(yearOf(utc("2026-12-31T23:30:00Z"))).toBe(2027);
  });

  it("dates Goodreads à minuit UTC", () => {
    expect(yearOf(utc("2027-01-01T00:00:00Z"))).toBe(2027);
    expect(yearOf(utc("2026-12-31T00:00:00Z"))).toBe(2026);
  });

  it("currentYear suit l'horloge fournie", () => {
    expect(currentYear(utc("2026-12-31T23:30:00Z"))).toBe(2027);
  });
});

describe("countReadInYear", () => {
  it("compte l'année demandée, signale les dates absentes sans les compter", () => {
    const rows = [
      { finishedAt: utc("2027-03-01T00:00:00Z") },
      { finishedAt: utc("2026-03-01T00:00:00Z") },
      { finishedAt: null },
    ];
    expect(countReadInYear(rows, 2027)).toEqual({ counted: 1, undated: 1 });
    expect(countReadInYear([], 2027)).toEqual(none);
  });
});

describe("computeGoalProgress", () => {
  const now = utc("2027-07-02T12:00:00Z"); // 183e jour de 365
  const at = (read: number, target = 12, year = 2027, when = now) =>
    computeGoalProgress({ year, target }, { counted: read, undated: 0 }, when);

  it("année sans lecture", () => {
    const p = at(0);
    expect([p.read, p.percent, p.barPercent]).toEqual([0, 0, 0]);
  });

  it("pourcentage arrondi à l'entier inférieur, non plafonné", () => {
    expect(at(1, 3).percent).toBe(33);
    expect(at(99, 100).percent).toBe(99);
    expect(at(100, 100).percent).toBe(100);
    const over = at(15);
    expect([over.percent, over.barPercent, over.reached, over.remaining]).toEqual([125, 100, true, 0]);
    expect(at(996, 1000).percent).toBe(99);
  });

  it("avance et retard en cours d'année", () => {
    expect(paceLabel(at(6))).toBe("Dans les temps");
    expect(paceLabel(at(8))).toBe("2 livres d'avance");
    expect(paceLabel(at(7))).toBe("1 livre d'avance");
    expect(paceLabel(at(5))).toBe("1 livre de retard");
    expect(paceLabel(at(3))).toBe("3 livres de retard");
  });

  it("pas d'écart pour année passée, future ou objectif atteint", () => {
    for (const p of [at(3, 12, 2026), at(3, 12, 2028), at(12), at(15)]) {
      expect(p.paceDelta).toBeNull();
      expect(paceLabel(p)).toBeNull();
    }
    expect(at(3, 12, 2026).period).toBe("past");
    expect(at(3, 12, 2028).period).toBe("future");
  });

  it("bornes de l'année et année bissextile", () => {
    expect(at(0, 12, 2027, utc("2027-01-01T12:00:00Z")).paceDelta).toBe(0); // round(12/365)
    expect(at(0, 365, 2027, utc("2027-01-01T12:00:00Z")).paceDelta).toBe(-1);
    expect(at(0, 100, 2027, utc("2027-12-31T12:00:00Z")).paceDelta).toBe(-100);
    expect(at(99, 100, 2027, utc("2027-12-31T12:00:00Z")).paceDelta).toBe(-1);
    // 1er mars: 60e jour en 2027, 61e en 2028 (366 jours)
    expect(at(0, 365, 2027, utc("2027-03-01T12:00:00Z")).paceDelta).toBe(-60);
    expect(at(0, 366, 2028, utc("2028-03-01T12:00:00Z")).paceDelta).toBe(-61);
  });
});

describe("progressText", () => {
  it("singulier et pluriel", () => {
    expect(progressText(0, 12)).toBe("0 sur 12 livres");
    expect(progressText(1, 12)).toBe("1 livre sur 12");
    expect(progressText(3, 12)).toBe("3 sur 12 livres");
    expect(progressText(0, 1)).toBe("0 sur 1 livre");
  });
});

describe("goalInput", () => {
  const target = (n: unknown) => goalInput.safeParse({ year: 2027, target: n }).success;
  it("valide l'objectif", () => {
    for (const bad of [0, -3, 1.5, 1001, "12"]) expect(target(bad)).toBe(false);
    for (const ok of [1, 1000]) expect(target(ok)).toBe(true);
  });
  it("valide l'année", () => {
    expect(goalInput.safeParse({ year: 1999, target: 5 }).success).toBe(false);
    expect(goalInput.safeParse({ year: 2101, target: 5 }).success).toBe(false);
  });
});
