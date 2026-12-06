import { describe, expect, it } from "vitest";
import { dragOffset, shouldDismiss } from "./swipeDismiss";

describe("shouldDismiss", () => {
  it("ferme au-delà de la distance seuil, même lent", () => {
    expect(shouldDismiss(80, 2000)).toBe(true);
    expect(shouldDismiss(200, 5000)).toBe(true);
  });
  it("garde ouverte un petit glissement lent", () => {
    expect(shouldDismiss(40, 1000)).toBe(false);
  });
  it("ferme sur un geste rapide assez long", () => {
    expect(shouldDismiss(40, 50)).toBe(true);
  });
  it("ignore un frôlement rapide trop court", () => {
    expect(shouldDismiss(10, 5)).toBe(false);
  });
  it("jamais vers le haut ni valeur invalide", () => {
    expect(shouldDismiss(-120, 100)).toBe(false);
    expect(shouldDismiss(0, 100)).toBe(false);
    expect(shouldDismiss(NaN, 100)).toBe(false);
  });
  it("durée nulle: pas de division par zéro", () => {
    expect(shouldDismiss(30, 0)).toBe(true);
  });
});

describe("dragOffset", () => {
  it("suit le doigt vers le bas seulement", () => {
    expect(dragOffset(35)).toBe(35);
    expect(dragOffset(-35)).toBe(0);
  });
});
