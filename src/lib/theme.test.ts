import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const set = vi.fn();
const revalidatePath = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ set, get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

import { setAccent, setTheme } from "../app/themeActions";
import { ACCENTS, ACCENT_PALETTES, PALETTES, THEMES, THEME_COLOR_HEX, parseAccent, parseTheme } from "./theme";

const VARS = ["background", "surface", "foreground", "muted", "border", "accent", "accent-foreground", "danger"];
const EXPLICIT = ["light", "dark", "color"] as const;

function channels(v: string): number[] {
  return v.split(" ").map(Number);
}

function luminance(v: string): number {
  const [r, g, b] = channels(v).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hex(v: string): string {
  return "#" + channels(v).map((c) => c.toString(16).padStart(2, "0")).join("");
}

describe("parseTheme / parseAccent", () => {
  it("accepte les valeurs connues", () => {
    for (const t of THEMES) expect(parseTheme(t)).toBe(t);
    for (const a of ACCENTS) expect(parseAccent(a)).toBe(a);
  });
  it("retombe sur les défauts", () => {
    for (const v of [undefined, "", "Dark", "dark ", "<script>", 42, null, {}]) {
      expect(parseTheme(v)).toBe("auto");
      expect(parseAccent(v)).toBe("violet");
    }
  });
});

describe("palettes", () => {
  it("sont complètes et bien formées", () => {
    for (const t of EXPLICIT) {
      expect(Object.keys(PALETTES[t]).sort()).toEqual([...VARS].sort());
      for (const val of Object.values(PALETTES[t])) {
        expect(val).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
        for (const c of channels(val)) expect(c).toBeLessThanOrEqual(255);
      }
    }
    expect(Object.keys(ACCENT_PALETTES).sort()).toEqual([...ACCENTS].sort());
    for (const a of ACCENTS) {
      for (const val of Object.values(ACCENT_PALETTES[a])) expect(val).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
    }
  });

  it("contrast() est étalonné", () => {
    expect(contrast("0 0 0", "255 255 255")).toBeCloseTo(21, 0);
  });

  const cases: [string, Record<string, string>][] = [
    ["light", PALETTES.light],
    ["dark", PALETTES.dark],
    ...ACCENTS.map((a): [string, Record<string, string>] => [
      `color/${a}`,
      { ...PALETTES.color, accent: ACCENT_PALETTES[a].accent, "accent-foreground": ACCENT_PALETTES[a].accentForeground },
    ]),
  ];

  it.each(cases)("contrastes WCAG AA (4,5:1) pour %s", (_name, p) => {
    const pairs: [string, string][] = [
      ["foreground", "background"],
      ["foreground", "surface"],
      ["muted", "background"],
      ["muted", "surface"],
      ["accent-foreground", "accent"],
      ["accent", "background"],
      ["accent", "surface"],
      ["danger", "background"],
      ["danger", "surface"],
    ];
    for (const [a, b] of pairs) {
      expect(contrast(p[a], p[b]), `${a}/${b}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("THEME_COLOR_HEX correspond au background", () => {
    for (const t of EXPLICIT) expect(THEME_COLOR_HEX[t]).toBe(hex(PALETTES[t].background));
  });
});

describe("synchro globals.css", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

  function block(selector: string): string {
    const start = css.indexOf(selector + " {");
    expect(start, `sélecteur ${selector}`).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf("}", start));
  }

  function expectVars(body: string, vars: Record<string, string>) {
    for (const [k, v] of Object.entries(vars)) expect(body, k).toContain(`--${k}: ${v};`);
  }

  it("reprend chaque palette dans le bon bloc", () => {
    expectVars(block(':root,\n[data-theme="light"]'), PALETTES.light);
    expectVars(block('[data-theme="dark"]'), PALETTES.dark);
    expectVars(block('[data-theme="color"]'), PALETTES.color);
    expect(block('[data-theme="light"]')).toContain("color-scheme: light");
    expect(block('[data-theme="dark"]')).toContain("color-scheme: dark");
    expect(block('[data-theme="color"]')).toContain("color-scheme: light");
  });

  it("reprend chaque accent", () => {
    for (const a of ACCENTS.filter((x) => x !== "violet")) {
      expectVars(block(`[data-theme="color"][data-accent="${a}"]`), {
        accent: ACCENT_PALETTES[a].accent,
        "accent-foreground": ACCENT_PALETTES[a].accentForeground,
      });
    }
    expect(PALETTES.color.accent).toBe(ACCENT_PALETTES.violet.accent);
  });

  it("le mode automatique reprend la palette sombre, en dernier", () => {
    const media = css.indexOf("@media (prefers-color-scheme: dark)");
    expect(media).toBeGreaterThan(css.indexOf('[data-theme="color"][data-accent="orange"]'));
    const body = css.slice(media, css.indexOf("body {"));
    expect(body).toContain(':root[data-theme="auto"]');
    expectVars(body, PALETTES.dark);
    expect(body).toContain("color-scheme: dark");
  });
});

describe("actions setTheme / setAccent", () => {
  beforeEach(() => {
    set.mockClear();
    revalidatePath.mockClear();
  });
  const opts = { maxAge: 31536000, path: "/", sameSite: "lax" };

  it("pose le cookie pour une valeur valide", async () => {
    await setTheme("dark");
    expect(set).toHaveBeenCalledWith("br_theme", "dark", opts);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    await setAccent("rose");
    expect(set).toHaveBeenCalledWith("br_accent", "rose", opts);
  });

  it("refuse une valeur forgée sans écrire de cookie", async () => {
    await expect(setTheme("Dark")).rejects.toThrow();
    await expect(setTheme("<script>")).rejects.toThrow();
    await expect(setAccent("jaune")).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("garde anti couleurs codées en dur", () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (p.endsWith(".tsx")) out.push(p);
    }
    return out;
  }

  it("aucun red-600, bg-white ou text-black dans src/**/*.tsx", () => {
    const bad = walk(join(process.cwd(), "src")).filter((f) => /red-600|bg-white|text-black/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
