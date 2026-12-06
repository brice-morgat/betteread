import { describe, expect, it } from "vitest";
import { nextDelay, pulseEtag, PULSE_INTERVAL_MS, PULSE_MAX_BACKOFF_MS } from "./pulse";
import { relativeDate } from "./format";

describe("nextDelay", () => {
  it("45 s en temps normal, arrêt si masqué ou hors ligne", () => {
    expect(nextDelay(0, true, true)).toBe(PULSE_INTERVAL_MS);
    expect(nextDelay(0, false, true)).toBeNull();
    expect(nextDelay(3, true, false)).toBeNull();
  });
  it("recul exponentiel plafonné à 5 min", () => {
    expect(nextDelay(1, true, true)).toBe(90_000);
    expect(nextDelay(2, true, true)).toBe(180_000);
    expect(nextDelay(3, true, true)).toBe(PULSE_MAX_BACKOFF_MS);
    expect(nextDelay(50, true, true)).toBe(PULSE_MAX_BACKOFF_MS);
  });
});

describe("pulseEtag", () => {
  it("change avec le compteur ou la date la plus récente", () => {
    const a = pulseEtag({ unread: 1, latest: "2026-01-01T00:00:00.000Z" });
    expect(pulseEtag({ unread: 1, latest: "2026-01-01T00:00:00.000Z" })).toBe(a);
    expect(pulseEtag({ unread: 2, latest: "2026-01-01T00:00:00.000Z" })).not.toBe(a);
    expect(pulseEtag({ unread: 0, latest: null })).toBe('W/"0-0"');
  });
});

describe("relativeDate", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  it("formats courts", () => {
    expect(relativeDate("2026-12-06T11:59:40Z", now)).toBe("à l’instant");
    expect(relativeDate("2026-12-06T11:55:00Z", now)).toBe("il y a 5 min");
    expect(relativeDate("2026-12-06T09:00:00Z", now)).toBe("il y a 3 h");
    expect(relativeDate("2026-12-05T10:00:00Z", now)).toBe("hier");
    expect(relativeDate("2026-12-03T12:00:00Z", now)).toBe("il y a 3 jours");
  });
});
