import { cookies } from "next/headers";

export const THEMES = ["auto", "light", "dark", "color"] as const;
export const ACCENTS = ["violet", "bleu", "vert", "rose", "orange"] as const;

export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];
export type ExplicitTheme = Exclude<Theme, "auto">;

export function parseTheme(v: unknown): Theme {
  return typeof v === "string" && (THEMES as readonly string[]).includes(v) ? (v as Theme) : "auto";
}

export function parseAccent(v: unknown): Accent {
  return typeof v === "string" && (ACCENTS as readonly string[]).includes(v) ? (v as Accent) : "violet";
}

export async function getTheme(): Promise<Theme> {
  return parseTheme((await cookies()).get("br_theme")?.value);
}

export async function getAccent(): Promise<Accent> {
  return parseAccent((await cookies()).get("br_accent")?.value);
}

export type Var =
  | "background"
  | "surface"
  | "foreground"
  | "muted"
  | "border"
  | "accent"
  | "accent-foreground"
  | "danger";

/** Valeurs «R G B» de chaque thème. Doivent rester identiques à src/app/globals.css (vérifié par test). */
export const PALETTES: Record<ExplicitTheme, Record<Var, string>> = {
  light: {
    background: "250 248 245",
    surface: "255 255 255",
    foreground: "28 25 23",
    muted: "120 113 108",
    border: "231 226 218",
    accent: "180 83 42",
    "accent-foreground": "255 255 255",
    danger: "185 28 28",
  },
  dark: {
    background: "15 14 13",
    surface: "26 24 22",
    foreground: "245 242 238",
    muted: "168 162 158",
    border: "43 40 37",
    accent: "224 122 77",
    "accent-foreground": "15 14 13",
    danger: "248 113 113",
  },
  color: {
    background: "255 244 214",
    surface: "255 252 240",
    foreground: "46 16 101",
    muted: "101 82 140",
    border: "233 196 120",
    accent: "109 40 217",
    "accent-foreground": "255 255 255",
    danger: "190 18 60",
  },
};

/** Accents du thème Coloré: seules ces deux variables changent. */
export const ACCENT_PALETTES: Record<Accent, { accent: string; accentForeground: string }> = {
  violet: { accent: "109 40 217", accentForeground: "255 255 255" },
  bleu: { accent: "3 105 161", accentForeground: "255 255 255" },
  vert: { accent: "4 120 87", accentForeground: "255 255 255" },
  rose: { accent: "190 24 93", accentForeground: "255 255 255" },
  orange: { accent: "194 65 12", accentForeground: "255 255 255" },
};

/** Couleur de la barre d'état / de titre (= background de chaque thème). */
export const THEME_COLOR_HEX: Record<ExplicitTheme, string> = {
  light: "#faf8f5",
  dark: "#0f0e0d",
  color: "#fff4d6",
};
