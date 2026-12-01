import { cookies } from "next/headers";

export type Lang = "fr" | "all";

/** Langue des livres affichés: français par défaut, «all» pour élargir à toutes les langues. */
export async function getLang(): Promise<Lang> {
  return (await cookies()).get("br_lang")?.value === "all" ? "all" : "fr";
}
