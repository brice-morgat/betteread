import { describe, expect, it } from "vitest";
import { progressStep } from "./progressStep";

describe("progression par pas", () => {
  it("borne les pas de une et dix pages", () => {
    expect(progressStep(3, -10, 300)).toBe(0);
    expect(progressStep(293, 10, 300)).toBe(300);
    expect(progressStep(20, 1, 300)).toBe(21);
    expect(progressStep(20, -1, 300)).toBe(19);
  });
});
