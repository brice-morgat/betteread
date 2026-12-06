import { describe, expect, it } from "vitest";
import { TROPES } from "./tropes";
import { tropeKeys } from "../lib/tropes";

describe("catalogue de tropes", () => {
  it("compte 40 entrées aux slugs uniques en kebab-case", () => {
    expect(TROPES).toHaveLength(40);
    const slugs = TROPES.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(40);
    for (const s of slugs) expect(s).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
  });

  it("a des libellés non vides, au plus 2 requêtes, des motifs et des graines valides", () => {
    for (const t of TROPES) {
      expect(t.fr.trim(), t.slug).not.toBe("");
      expect(t.en.trim(), t.slug).not.toBe("");
      expect(t.queriesFr.length, t.slug).toBeLessThanOrEqual(2);
      expect(t.patterns.length + (t.weakPatterns?.length ?? 0), t.slug).toBeGreaterThan(0);
      for (const [title, author] of t.seeds ?? []) {
        expect(title.trim()).not.toBe("");
        expect(author.trim()).not.toBe("");
      }
    }
  });

  it("n'a aucune collision de libellé, d'alias ou de slug entre deux tropes", () => {
    const owner = new Map<string, string>();
    for (const t of TROPES) {
      for (const k of tropeKeys(t)) {
        const other = owner.get(k);
        expect(other === undefined || other === t.slug, `« ${k} » : ${other} et ${t.slug}`).toBe(true);
        owner.set(k, t.slug);
      }
    }
  });

  it("ne mêle pas les motifs: un motif ne contient pas d'accent (texte normalisé)", () => {
    for (const t of TROPES) {
      for (const p of [...t.patterns, ...(t.weakPatterns ?? [])]) {
        expect(p.source.normalize("NFD")).toBe(p.source);
      }
    }
  });
});
