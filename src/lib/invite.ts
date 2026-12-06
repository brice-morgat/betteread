import { createHash, timingSafeEqual } from "crypto";

/**
 * Inscription sur invitation (variable INVITE_CODE):
 *  - code configuré: il est exigé, en développement comme en production;
 *  - pas de code: inscriptions fermées en production, libres en développement.
 */
export type RegistrationMode = "invite" | "open" | "closed";

const configuredCode = () => process.env.INVITE_CODE?.trim() ?? "";

export function registrationMode(): RegistrationMode {
  if (configuredCode()) return "invite";
  return process.env.NODE_ENV === "production" ? "closed" : "open";
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Comparaison à temps constant (sur des empreintes, de longueur fixe). */
export function inviteMatches(given: unknown): boolean {
  const expected = configuredCode();
  if (!expected || typeof given !== "string") return false;
  return timingSafeEqual(digest(given.trim()), digest(expected));
}
