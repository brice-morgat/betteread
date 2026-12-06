import { createHash, createHmac, randomBytes } from "crypto";
import { db } from "./db";

const PREFIX = "brsync_";

/** Jeton de synchro, recalculable: HMAC(AUTH_SECRET, userId + sel). Rien de secret n'est stocké en base. */
export function deriveToken(userId: string, salt: string, secret = process.env.AUTH_SECRET): string {
  if (!secret) throw new Error("AUTH_SECRET manquant: impossible de générer un jeton de synchro.");
  return PREFIX + createHmac("sha256", secret).update(`${userId}:${salt}`).digest("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function extractBearer(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(brsync_[A-Za-z0-9_-]{40,})$/);
  return m ? m[1] : null;
}

/** Émet un nouveau jeton (nouveau sel). L'ancien cesse immédiatement de fonctionner. */
export async function issueSyncToken(userId: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const token = deriveToken(userId, salt);
  await db.syncLink.upsert({
    where: { userId_provider: { userId, provider: "goodreads" } },
    create: { userId, provider: "goodreads", tokenHash: hashToken(token), tokenSalt: salt, status: "token-issued" },
    update: { tokenHash: hashToken(token), tokenSalt: salt, status: "token-issued" },
  });
  return token;
}

/** Jeton actuel de l'utilisateur (pour réafficher ses favoris sans en régénérer), ou null. */
export async function currentSyncToken(userId: string): Promise<string | null> {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  if (!link?.tokenHash || !link.tokenSalt) return null; // jeton d'avant le sel: à régénérer une fois
  const token = deriveToken(userId, link.tokenSalt);
  return hashToken(token) === link.tokenHash ? token : null; // secret changé: jeton à régénérer
}

export async function revokeSyncToken(userId: string) {
  await db.syncLink.updateMany({
    where: { userId, provider: "goodreads" },
    // Reconnecter ne doit pas réactiver l'écriture ni envoyer d'anciens changements.
    data: { tokenHash: null, tokenSalt: null, encryptedAuth: null, status: "disconnected", writeEnabled: false },
  });
  await db.syncOp.deleteMany({ where: { userId, status: "pending" } });
}

/** Retourne l'utilisateur propriétaire du jeton, ou null. */
export async function userForToken(token: string): Promise<string | null> {
  const link = await db.syncLink.findUnique({ where: { tokenHash: hashToken(token) } });
  return link?.userId ?? null;
}

/** Utilisateur identifié par l'en-tête «Authorization: Bearer brsync_…» de la requête, ou null. */
export async function userFromRequest(req: Request): Promise<string | null> {
  const token = extractBearer(req.headers.get("authorization"));
  return token ? userForToken(token) : null;
}

/** Les pages Goodreads sont les seules autorisées à appeler le point de réception depuis un navigateur. */
export function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin !== null && /^https:\/\/([a-z0-9-]+\.)*goodreads\.com$/.test(origin);
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin! } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}
