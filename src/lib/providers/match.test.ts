import { describe, expect, it } from "vitest";
import { authorMatches, parseTitle, titleMatches } from "./match";

describe("parseTitle", () => {
  it.each([
    ["Lakestone - tome 2", "Lakestone", 2],
    ["Twisted Games - Tome 02 - Version française", "Twisted Games", 2],
    ["God of Wrath, Legacy of Gods Tome 3 (Edition Française)", "God of Wrath, Legacy of Gods", 3],
    ["Cuero Assasino (Tome 3) le final explosif de la trilogie", "Cuero Assasino", 3],
    ["JE - Prix Goncourt des Lycéens 2026", "JE", undefined],
    ["Abysses T01", "Abysses", 1],
  ])("nettoie «%s»", (raw, title, volume) => {
    expect(parseTitle(raw)).toEqual({ title, volume });
  });
});

describe("titleMatches", () => {
  it.each([
    ["Tout sauf te perdre", "L’Empire des King T.1 : Tout sauf te perdre"],
    ["One Piece", "ONE PIECE 1"],
    ["Lakestone - tome 1", "Lakestone"],
    ["L'Étranger", "L’étranger"],
  ])("accepte «%s» pour «%s»", (wanted, candidate) => {
    expect(titleMatches(wanted, candidate)).toBe(true);
  });

  it.each([
    ["Lakestone - tome 2", "Lakestone"],
    ["One Piece - Édition originale - Tome 114", "One Piece, tome 1"],
    ["Astérix - Le royaume de Nubie - album illustré", "Astérix le Gaulois"],
    ["Twisted Games", "Twisted Love / Twisted Games / Twisted Hate"],
    ["Orlando", "Contemporary authors"],
  ])("refuse «%s» pour «%s»", (wanted, candidate) => {
    expect(titleMatches(wanted, candidate)).toBe(false);
  });

  it("exige un auteur en commun", () => {
    expect(authorMatches(["Valérie Perrin"], ["Valerie Perrin"])).toBe(true);
    expect(authorMatches(["Catherine Nay"], ["Charles Perrault"])).toBe(false);
    expect(authorMatches([], ["Charles Perrault"])).toBe(false);
  });
});
