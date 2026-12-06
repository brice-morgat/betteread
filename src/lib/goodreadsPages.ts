/** Types de pages Goodreads que BetterRead sait reconnaître (d'après l'adresse). */
export type GoodreadsPageKind = "book" | "shelf" | "review" | "edit" | "other";

export function classifyGoodreadsUrl(url: string): GoodreadsPageKind {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return "other";
  }
  if (/^\/book\/show\//.test(path)) return "book";
  if (/^\/review\/list(\/|$)/.test(path)) return "shelf";
  if (/^\/review\/show\//.test(path)) return "review";
  if (/^\/review\/edit\//.test(path)) return "edit"; // formulaire de modification d'un avis
  return "other";
}

/** Un appel réseau observé par l'enregistreur dans la page Goodreads (jamais d'en-têtes: ni cookie ni jeton). */
export interface RecordedCall {
  action?: string; // en-tête «next-action»
  method: string;
  url: string;
  body?: string;
  status?: number;
  response?: string;
}

// Tout nom de champ qui contient l'un de ces mots est considéré comme sensible (token, jwt, secret…).
const SENSITIVE_KEY = "[\\w-]*(?:token|jwt|secret|password|passwd|authorization|signature|api[-_]?key)[\\w-]*";

/** Masque les valeurs sensibles d'un texte (formulaire, JSON ou adresse). */
export function redactSecrets(text: string): string {
  return text
    .replace(new RegExp(`((?:^|[?&])(?:${SENSITIVE_KEY})=)[^&#]*`, "gi"), "$1REDACTED")
    .replace(new RegExp(`("(?:${SENSITIVE_KEY})"\\s*:\\s*")[^"]*(")`, "gi"), "$1REDACTED$2");
}

export function redactRecording(calls: RecordedCall[]): RecordedCall[] {
  return calls.map((c) => ({
    method: c.method.toUpperCase(),
    url: redactSecrets(c.url),
    body: c.body === undefined ? undefined : redactSecrets(c.body),
    action: c.action,
    status: c.status,
    response: c.response === undefined ? undefined : redactSecrets(c.response),
  }));
}

/**
 * Retire les jetons de sécurité (CSRF) d'une page avant de l'écrire sur disque.
 * On garde les noms de champs (utiles pour comprendre les formulaires) mais pas leurs valeurs.
 */
export function redactHtml(html: string): string {
  return (
    html
      .replace(/<input\b[^>]*authenticity_token[^>]*>/gi, (tag) => tag.replace(/value="[^"]*"/i, 'value="REDACTED"'))
      .replace(/<meta\b[^>]*name="csrf-token"[^>]*>/gi, (tag) => tag.replace(/content="[^"]*"/i, 'content="REDACTED"'))
      // Les fiches livre embarquent un jeton de session (JWT) et une clé d'API dans les données de la page.
      .replace(new RegExp(`("${SENSITIVE_KEY}"\\s*:\\s*")[^"]*(")`, "gi"), "$1REDACTED$2")
  );
}
