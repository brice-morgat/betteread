// Vitest compile le JSX en mode classique: React doit exister globalement.
import React from "react";
import { describe, expect, it } from "vitest";
import { squareLabel } from "./ChapterSquare";
import { UnreadBadge } from "./UnreadBadge";

(globalThis as { React?: typeof React }).React = React;

describe("squareLabel", () => {
  it("non lu, lu, avec notes, avec messages", () => {
    expect(squareLabel(3, false, 0, 0)).toBe("Chapitre 3, non lu");
    expect(squareLabel(3, true, 0, 0)).toBe("Chapitre 3, lu");
    expect(squareLabel(3, false, 2, 0)).toBe("Chapitre 3, non lu, 2 notes");
    expect(squareLabel(3, false, 1, 4)).toBe("Chapitre 3, non lu, 1 note, 4 messages non lus");
  });
});

describe("UnreadBadge", () => {
  const text = (count: number) => {
    const el = UnreadBadge({ count });
    return el === null ? null : (el.props as { children: unknown }).children;
  };
  it("rien pour 0, négatif ou non entier", () => {
    expect(UnreadBadge({ count: 0 })).toBeNull();
    expect(UnreadBadge({ count: -2 })).toBeNull();
    expect(UnreadBadge({ count: 1.5 })).toBeNull();
  });
  it("affiche le nombre, 99+ au-delà de 99", () => {
    expect(text(5)).toBe(5);
    expect(text(99)).toBe(99);
    expect(text(120)).toBe("99+");
  });
});
