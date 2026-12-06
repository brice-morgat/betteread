import { describe, expect, it } from "vitest";
import { buildBookmarklet, buildRecorder, buildUserscript } from "./bookmarklet";

const APP = "https://betterread.test";
const PAGE = "https://www.goodreads.com/book/show/1";

/** Exécute le favori avec un navigateur simulé; retourne ce qu'il a lu et envoyé. */
async function run(page: { ok: boolean; status: number; html: string }) {
  const fetched: { url: string; init?: RequestInit }[] = [];
  const posted: { url: string; kind: string; html: string }[] = [];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    fetched.push({ url, init });
    if (url === PAGE) return { ok: page.ok, status: page.status, url, text: async () => page.html };
    if (init?.method === "POST") posted.push(JSON.parse(String(init.body)));
    return { ok: true, status: 200, json: async () => ({ pageKind: "book" }) };
  };
  const code = decodeURIComponent(buildBookmarklet(APP, "jeton").replace(/^javascript:/, ""));
  const message = await new Promise<string>((done) => {
    new Function("location", "document", "fetch", "alert", "window", code)(
      { hostname: "www.goodreads.com", href: PAGE },
      { documentElement: { outerHTML: "<html>onglet ancien</html>" } },
      fakeFetch,
      done,
      {},
    );
  });
  return { fetched, posted, message };
}

describe("favori", () => {
  it("envoie la page redemandée à Goodreads, jetons retirés, jamais le contenu de l'onglet", async () => {
    const { fetched, posted } = await run({ ok: true, status: 200, html: '<p>frais</p>{"jwtToken":"secret"}' });
    expect(fetched[0]).toEqual({ url: PAGE, init: { credentials: "include", cache: "no-store" } });
    expect(posted).toEqual([{ kind: "page", url: PAGE, html: '<p>frais</p>{"jwtToken":"REDACTED"}' }]);
  });

  it("n'envoie rien si la page ne peut pas être relue", async () => {
    const { posted, message } = await run({ ok: false, status: 503, html: "" });
    expect(posted).toEqual([]);
    expect(message).toContain("503");
  });
});

describe("script automatique", () => {
  it("est un script valide qui annonce ce qu'il fait sur une étagère ouverte à la main", async () => {
    const shown: string[] = [];
    const box = {
      style: {},
      isConnected: false,
      remove() {},
      set textContent(t: string) {
        shown.push(t);
      },
    };
    const document = { body: { appendChild() {} }, createElement: () => box, visibilityState: "visible" };
    const fakeFetch = async (url: string) => ({
      ok: true,
      status: 200,
      url,
      text: async () => "",
      json: async () => ({ pageKind: "shelf", message: "2 livres reçus" }),
    });
    new Function("location", "document", "fetch", "window", "setInterval", "setTimeout", buildUserscript(APP, "jeton"))(
      { hostname: "www.goodreads.com", href: PAGE, pathname: "/review/list/1", hash: "" },
      document,
      fakeFetch,
      { name: "" },
      () => 0,
      () => 0,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(shown.at(-1)).toContain("2 livres reçus");
  });
});

describe("enregistreur", () => {
  it("envoie l'action dès son départ, avant un éventuel rechargement de la page", async () => {
    const sent: { url: string; calls: unknown[] }[] = [];
    const fakeFetch = async (url: string, init?: RequestInit) => {
      if (url.startsWith(APP)) sent.push(JSON.parse(String(init?.body)));
      else await new Promise(() => {}); // Goodreads ne répond jamais: la page est partie
      return {};
    };
    const window: { fetch: typeof fakeFetch } = { fetch: fakeFetch };
    const code = decodeURIComponent(buildRecorder(APP, "jeton").replace(/^javascript:/, ""));
    new Function("location", "window", "document", "navigator", "XMLHttpRequest", "HTMLFormElement", "performance", "alert", code)(
      { hostname: "www.goodreads.com", href: PAGE },
      window,
      { addEventListener() {} },
      {},
      { prototype: {} },
      { prototype: {} },
      { now: () => 0 },
      () => {},
    );
    await new Promise((r) => setTimeout(r, 0));
    void window.fetch("/review/edit/1", { method: "POST", body: "[1]", headers: { "Next-Action": "abc", Authorization: "x" } });
    void window.fetch("/logging", { method: "POST", body: "bruit" });
    expect(sent.map((s) => s.calls)).toEqual([
      [{ method: "POST", url: "https://www.goodreads.com/review/edit/1", body: "[1]", action: "abc" }],
    ]);
  });
});
