/**
 * Requêtes vers www.goodreads.com faites par le serveur avec la session de l'utilisateur.
 * Les cookies ne partent jamais ailleurs: toute autre origine est refusée, redirections comprises.
 * En-têtes et formulaires d'écriture repris des projets MIT ShelfSync (Lyfts) et goodreads-sync (biggy-spoon).
 */
export const GOODREADS = "https://www.goodreads.com";

export type Cookies = Record<string, string>;

export type GoodreadsErrorKind = "expired" | "blocked" | "unavailable";

export class GoodreadsError extends Error {
  constructor(
    readonly kind: GoodreadsErrorKind,
    message: string,
  ) {
    super(message);
  }
}

const expired = () => new GoodreadsError("expired", "Session Goodreads refusée: renvoyez-la avec l'extension.");

export interface Page {
  status: number;
  html: string;
  /** Adresse finale, après redirections. */
  url: URL;
}

const BROWSER = {
  // Sans en-têtes de navigateur, Goodreads boucle sur des redirections.
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
  "Accept-Language": "en-US,en;q=0.9",
};

const MAX_BODY = 8_000_000;
const SIGN_IN = /\/(user\/(sign_in|sign_up|new)|ap\/signin)\b/;

export class GoodreadsClient {
  private jar: Map<string, string>;
  private csrf: string | null = null;
  /** Vrai si Goodreads a renouvelé des cookies: à réenregistrer. */
  changed = false;

  constructor(
    cookies: Cookies,
    private fetchImpl: typeof fetch = fetch,
  ) {
    this.jar = new Map(Object.entries(cookies));
  }

  cookies(): Cookies {
    return Object.fromEntries(this.jar);
  }

  private absorb(res: Response) {
    for (const header of res.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";");
      const i = pair.indexOf("=");
      if (i <= 0) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const removed =
        !value ||
        attributes.some((a) => /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(a)) ||
        attributes.some((a) => {
          const date = a.match(/^\s*expires\s*=\s*(.+)$/i)?.[1];
          return !!date && Date.parse(date) < Date.now();
        });
      if (removed) this.changed = this.jar.delete(name) || this.changed;
      else if (this.jar.get(name) !== value) {
        this.jar.set(name, value);
        this.changed = true;
      }
    }
  }

  private async send(url: URL, init: RequestInit, headers: Record<string, string>): Promise<Response> {
    if (url.origin !== GOODREADS) throw new GoodreadsError("unavailable", "Redirection hors de Goodreads refusée.");
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        ...init,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
        headers: { ...BROWSER, ...headers, Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      });
    } catch {
      throw new GoodreadsError("unavailable", "Goodreads injoignable.");
    }
    this.absorb(res);
    if (res.status === 202 || res.headers.get("x-amzn-waf-action")) {
      // Jamais contourné ni résolu: on dit où il est apparu.
      const what = init.method === "POST" ? "l'écriture" : "la lecture";
      const where = url.pathname.replace(/\d+/g, "N");
      throw new GoodreadsError("blocked", `Goodreads a bloqué ${what} (contrôle anti-robot sur ${where}).`);
    }
    return res;
  }

  private async text(res: Response): Promise<string> {
    const body = await res.text().catch(() => {
      throw new GoodreadsError("unavailable", "Réponse de Goodreads interrompue.");
    });
    if (body.length > MAX_BODY) throw new GoodreadsError("unavailable", "Réponse de Goodreads trop volumineuse.");
    return body;
  }

  private navigate(url: URL): Promise<Response> {
    return this.send(
      url,
      { method: "GET" },
      {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        Referer: `${GOODREADS}/`,
        "Upgrade-Insecure-Requests": "1",
      },
    );
  }

  /** Lit une page comme une navigation, en suivant les redirections internes. */
  async get(path: string): Promise<Page> {
    let url = new URL(path, GOODREADS);
    for (let hop = 0; hop < 6; hop++) {
      const res = await this.navigate(url);
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        url = new URL(location, url);
        if (SIGN_IN.test(url.pathname)) throw expired();
        continue;
      }
      if (res.status === 401) throw expired();
      if (res.status === 429 || res.status >= 500) {
        throw new GoodreadsError("unavailable", `Goodreads indisponible (code ${res.status}).`);
      }
      const html = await this.text(res);
      this.csrf =
        html.match(/<meta\s[^>]*name="csrf-token"[^>]*content="([^"]+)"/)?.[1] ??
        html.match(/<meta\s[^>]*content="([^"]+)"[^>]*name="csrf-token"/)?.[1] ??
        this.csrf;
      return { status: res.status, html, url };
    }
    throw new GoodreadsError("unavailable", "Trop de redirections chez Goodreads.");
  }

  /**
   * Jeton des formulaires, pris sur la dernière page lue; à défaut sur la bibliothèque (l'accueil est souvent
   * soumis au contrôle anti-robot).
   */
  private async csrfToken(): Promise<string> {
    if (!this.csrf) await this.get("/review/list?shelf=all&per_page=1");
    if (!this.csrf) throw new GoodreadsError("unavailable", "Jeton de formulaire introuvable chez Goodreads.");
    return this.csrf;
  }

  /** Un script du site (JavaScript), ou null s'il n'est pas servi tel quel. */
  async asset(path: string): Promise<string | null> {
    const res = await this.send(new URL(path, GOODREADS), { method: "GET" }, { Accept: "*/*", Referer: `${GOODREADS}/` });
    return res.status === 200 ? await this.text(res) : null;
  }

  /** Server Action Next.js (corps texte, en-têtes fournis). Aucune redirection suivie. */
  async action(path: string, headers: Record<string, string>, body: string): Promise<{ status: number; body: string }> {
    const res = await this.send(new URL(path, GOODREADS), { method: "POST", body }, headers);
    const location = res.headers.get("location");
    if (res.status === 401 || (location && SIGN_IN.test(location))) throw expired();
    return { status: res.status, body: await this.text(res) };
  }

  /** Envoie un formulaire (appel AJAX du site). Ne suit aucune redirection: une écriture n'est jamais rejouée. */
  async post(path: string, form: Record<string, string> = {}, referer = "/"): Promise<{ status: number; body: string }> {
    const token = await this.csrfToken();
    const res = await this.send(
      new URL(path, GOODREADS),
      { method: "POST", body: new URLSearchParams(form).toString() },
      {
        Accept: "*/*",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-CSRF-Token": token,
        "X-Requested-With": "XMLHttpRequest",
        Origin: GOODREADS,
        Referer: new URL(referer, GOODREADS).href,
      },
    );
    const location = res.headers.get("location");
    if (res.status === 401 || (location && SIGN_IN.test(location))) throw expired();
    return { status: res.status, body: await this.text(res) };
  }

  /**
   * Identifiant Goodreads d'un ISBN, lu dans l'adresse de redirection. La fiche elle-même n'est pas demandée:
   * elle est inutile ici et souvent soumise au contrôle anti-robot.
   */
  async bookIdForIsbn(isbn: string): Promise<string | null> {
    let url = new URL(`/book/isbn/${encodeURIComponent(isbn)}`, GOODREADS);
    for (let hop = 0; hop < 4; hop++) {
      const res = await this.navigate(url);
      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) return null;
      url = new URL(location, url);
      if (SIGN_IN.test(url.pathname)) throw expired();
      const id = url.pathname.match(/^\/book\/show\/(\d+)/)?.[1];
      if (id) return id;
    }
    return null;
  }

  /** Numéro du compte connecté: Goodreads redirige «/review/list» vers sa propre étagère. */
  async accountId(): Promise<string> {
    const { url } = await this.get("/review/list?shelf=all&per_page=1");
    const id = url.pathname.match(/^\/review\/list\/(\d+)/)?.[1];
    if (!id) throw expired();
    return id;
  }
}
