import type { Config } from "tailwindcss";

const c = (v: string) => `rgb(var(--${v}) / <alpha-value>)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: c("background"),
        surface: c("surface"),
        foreground: c("foreground"),
        muted: c("muted"),
        border: c("border"),
        accent: c("accent"),
        "accent-foreground": c("accent-foreground"),
        danger: c("danger"),
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        serif: ['ui-serif', 'Georgia', '"Times New Roman"', 'serif'],
      },
    },
  },
  // hover: seulement pour les pointeurs qui survolent (évite le survol « collant » sur iPhone).
  future: { hoverOnlyWhenSupported: true },
  plugins: [],
};

export default config;
