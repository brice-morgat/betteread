import { describe, expect, it } from "vitest";
import { isKeyboardOpen, keyboardInset } from "./keyboardInset";

describe("keyboardInset", () => {
  it("0 sans clavier", () => {
    expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
  });
  it("hauteur du clavier iOS", () => {
    expect(keyboardInset(844, { height: 510, offsetTop: 0 })).toBe(334);
  });
  it("tient compte du décalage haut (page défilée sous le clavier)", () => {
    expect(keyboardInset(844, { height: 510, offsetTop: 100 })).toBe(234);
  });
  it("jamais négatif ni NaN", () => {
    expect(keyboardInset(800, { height: 900, offsetTop: 0 })).toBe(0);
    expect(keyboardInset(800, { height: NaN, offsetTop: 0 })).toBe(0);
  });
});

describe("isKeyboardOpen", () => {
  it("ignore une barre d'adresse qui se replie", () => {
    expect(isKeyboardOpen(60)).toBe(false);
  });
  it("détecte un clavier", () => {
    expect(isKeyboardOpen(120)).toBe(true);
    expect(isKeyboardOpen(334)).toBe(true);
  });
});
