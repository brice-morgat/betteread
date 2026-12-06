/**
 * Session Goodreads de l'utilisateur, chiffrée en base (AES-256-GCM, clé dérivée d'AUTH_SECRET).
 * Elle donne accès à son compte: jamais journalisée, jamais renvoyée au navigateur.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";
import { db } from "./db";
import type { Cookies } from "./goodreadsClient";

export interface StoredSession {
  cookies: Cookies;
  savedAt: string;
}

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET manquant: impossible de protéger la session Goodreads.");
  return Buffer.from(hkdfSync("sha256", secret, "", "betterread:goodreads-session", 32));
}

/** Liée à l'utilisateur: la valeur recopiée sur un autre compte ne se déchiffre pas. */
export function encryptSession(userId: string, session: StoredSession): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(userId));
  const data = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/** `null` si illisible (secret changé, valeur altérée): l'utilisateur renvoie alors sa session. */
export function decryptSession(userId: string, value: string): StoredSession | null {
  try {
    const [version, iv, tag, data] = value.split(".");
    if (version !== "v1") return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"))
      .setAAD(Buffer.from(userId))
      .setAuthTag(Buffer.from(tag, "base64url"));
    const json = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
    return JSON.parse(json) as StoredSession;
  } catch {
    return null;
  }
}

const where = (userId: string) => ({ userId_provider: { userId, provider: "goodreads" } });

export async function loadSession(userId: string): Promise<(StoredSession & { sealed: string }) | null> {
  const link = await db.syncLink.findUnique({ where: where(userId) });
  if (!link?.encryptedAuth) return null;
  const session = decryptSession(userId, link.encryptedAuth);
  return session ? { ...session, sealed: link.encryptedAuth } : null;
}

export const hasSession = async (userId: string) => !!(await loadSession(userId));

/**
 * Garde les cookies renouvelés par Goodreads, seulement si la session n'a pas été remplacée ou effacée entre-temps.
 */
export async function renewSession(userId: string, sealed: string, session: StoredSession): Promise<void> {
  await db.syncLink.updateMany({
    where: { userId, provider: "goodreads", encryptedAuth: sealed },
    data: { encryptedAuth: encryptSession(userId, session) },
  });
}

/** Session refusée par Goodreads: on l'efface et on le dit dans les Réglages. */
export async function expireSession(userId: string, sealed: string): Promise<void> {
  await db.syncLink.updateMany({
    where: { userId, provider: "goodreads", encryptedAuth: sealed },
    data: { encryptedAuth: null, status: "session-expired" },
  });
}

export async function forgetSession(userId: string): Promise<void> {
  await db.syncLink.updateMany({
    where: { userId, provider: "goodreads" },
    data: { encryptedAuth: null, status: "token-issued" },
  });
}
