/**
 * Adresse publique de l'application, telle que la voit le navigateur (écrite dans le script de synchro).
 *
 * Derrière un proxy, `req.url` contient l'adresse interne (ex. http://localhost:3000). On prend dans l'ordre:
 *  1. APP_URL (recommandé en production), sinon AUTH_URL;
 *  2. les en-têtes X-Forwarded-Host/Proto, seulement avec TRUST_PROXY=true;
 *  3. l'en-tête Host de la requête;
 *  4. `req.url`.
 */
export function publicOrigin(req: Request): string {
  const url = new URL(req.url);
  const trusted = process.env.TRUST_PROXY === "true";
  const first = (name: string) => (trusted ? req.headers.get(name)?.split(",")[0].trim() : undefined);
  const proto = first("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = first("x-forwarded-host") || req.headers.get("host");

  for (const candidate of [process.env.APP_URL, process.env.AUTH_URL, host && `${proto}://${host}`]) {
    const origin = httpOrigin(candidate);
    if (origin) return origin;
  }
  return url.origin;
}

function httpOrigin(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}
