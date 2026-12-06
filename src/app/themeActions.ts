"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { parseAccent, parseTheme } from "../lib/theme";

const OPTIONS = { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax" } as const;

/** Mémorise le thème (préférence locale à l'appareil, sans authentification). Une valeur forgée est refusée. */
export async function setTheme(theme: string) {
  if (parseTheme(theme) !== theme) throw new Error("Thème inconnu");
  (await cookies()).set("br_theme", theme, OPTIONS);
  revalidatePath("/", "layout");
}

/** Mémorise l'accent du thème Coloré. */
export async function setAccent(accent: string) {
  if (parseAccent(accent) !== accent) throw new Error("Accent inconnu");
  (await cookies()).set("br_accent", accent, OPTIONS);
  revalidatePath("/", "layout");
}
