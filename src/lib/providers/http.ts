export class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    // La clé d'API ne doit pas finir dans les journaux.
    super(`HTTP ${status} for ${url.replace(/([?&]key=)[^&]+/, "$1…")}`);
  }
}

/** Les fournisseurs n'ont pas pu répondre: à distinguer d'un livre qui n'existe pas. */
export class ProviderUnavailableError extends Error {
  constructor() {
    super("Catalogue momentanément indisponible, réessayez plus tard.");
  }
}

/** fetch JSON avec timeout et cache serveur d'1h (quotas + rapidité). */
export async function getJson<T>(url: string, revalidate = 3600): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    next: { revalidate },
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    // Google répond 400 à une clé invalide: c'est un refus d'accès, pas un livre qui n'existe pas.
    const badKey = res.status === 400 && /api[ _]key/i.test(await res.text().catch(() => ""));
    throw new HttpError(badKey ? 403 : res.status, url);
  }
  return (await res.json()) as T;
}

/** Page HTML publique (classements sans API). Aucune donnée personnelle n'est envoyée. */
export async function getText(url: string, revalidate = 3600): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    next: { revalidate },
    headers: { Accept: "text/html" },
  });
  if (!res.ok) throw new HttpError(res.status, url);
  return res.text();
}

export function toIsbn13(list: unknown): string | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.find((x): x is string => typeof x === "string" && /^97[89]\d{10}$/.test(x));
}

export function yearOf(s: unknown): number | undefined {
  const m = typeof s === "string" ? s.match(/\d{4}/) : null;
  return m ? Number(m[0]) : undefined;
}
