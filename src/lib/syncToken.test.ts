import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ db: {} }));

import { buildBookmarklet, buildRecorder, buildUserscript } from "./bookmarklet";
import { APPSYNC_URL } from "./goodreadsApi";
import { corsHeaders, deriveToken, extractBearer, hashToken } from "./syncToken";

const generateToken = () => deriveToken("user-1", Math.random().toString(36), "secret-de-test");

describe("jeton de synchro", () => {
  it("génère des jetons uniques, longs et préfixés", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^brsync_[A-Za-z0-9_-]{43}$/);
  });

  it("se recalcule à l'identique (pour réafficher les favoris sans régénérer)", () => {
    expect(deriveToken("u", "sel", "s")).toBe(deriveToken("u", "sel", "s"));
  });

  it("change avec l'utilisateur, le sel ou le secret du serveur", () => {
    const base = deriveToken("u", "sel", "s");
    expect(deriveToken("autre", "sel", "s")).not.toBe(base);
    expect(deriveToken("u", "autre", "s")).not.toBe(base);
    expect(deriveToken("u", "sel", "autre")).not.toBe(base);
  });

  it("refuse de fonctionner sans secret serveur", () => {
    expect(() => deriveToken("u", "sel", "")).toThrow(/AUTH_SECRET/);
  });

  it("ne stocke qu'une empreinte: déterministe, différente du jeton, 64 caractères hex", () => {
    const t = generateToken();
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("extrait le jeton d'un en-tête Bearer valide, rejette le reste", () => {
    const t = generateToken();
    expect(extractBearer(`Bearer ${t}`)).toBe(t);
    expect(extractBearer(t)).toBeNull();
    expect(extractBearer("Bearer abc")).toBeNull();
    expect(extractBearer("Basic xxx")).toBeNull();
    expect(extractBearer(null)).toBeNull();
  });
});

describe("CORS", () => {
  it.each(["https://www.goodreads.com", "https://goodreads.com"])("autorise %s", (o) => {
    expect(corsHeaders(o)["Access-Control-Allow-Origin"]).toBe(o);
  });

  it.each([
    "https://evil.com",
    "https://goodreads.com.evil.com",
    "https://notgoodreads.com",
    "http://www.goodreads.com",
    null,
  ])("n'autorise pas %s", (o) => {
    expect(corsHeaders(o)["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});

describe("favori (bookmarklet)", () => {
  const link = buildBookmarklet("https://betterread.example", generateToken());
  const code = decodeURIComponent(link.replace("javascript:", ""));

  it("est un lien javascript: sur une seule ligne", () => {
    expect(link.startsWith("javascript:")).toBe(true);
    expect(link).not.toMatch(/\s/);
  });

  it("contient du JavaScript syntaxiquement valide", () => {
    expect(() => new Function(code)).not.toThrow();
  });

  it("vise l'application, envoie le jeton en Bearer et le HTML de la page", () => {
    expect(code).toContain("https://betterread.example");
    expect(code).toContain("Bearer");
    expect(code).toContain("/api/sync/goodreads/ingest");
    expect(code).toContain("fetch(location.href");
    expect(code).not.toContain("outerHTML"); // le contenu de l'onglet peut dater de son chargement
  });

  it("refuse de s'exécuter hors de goodreads.com", () => {
    expect(code).toContain("goodreads\\.com");
  });

  it("n'écrit que vers l'API Goodreads codée en dur et refuse toute autre adresse demandée par le serveur", () => {
    expect(code).toContain(JSON.stringify(APPSYNC_URL));
    expect(code).toContain("if(q.url!==E)continue");
    expect(code).not.toMatch(/\beval\b|new Function|document\.cookie/);
  });

  it("retire les jetons du HTML avant de l'envoyer à BetterRead (page ouverte et pages récupérées)", () => {
    expect(code).toContain("html:C(await f.text())");
    expect(code).toContain("html:C(h)");
    // Même filtre que côté serveur: on l'exécute sur un extrait réaliste.
    const clean = new Function(`${code.match(/const C=[^;]+;/)![0]}; return C;`)() as (h: string) => string;
    const out = clean('{"jwtToken":"aaa.bbb.ccc","apiKey":"da2-x","locale":"fr","title":"Dune"}');
    expect(out).not.toMatch(/aaa\.bbb|da2-x/);
    expect(out).toContain('"locale":"fr"');
    expect(out).toContain('"title":"Dune"');
  });

  it("n'utilise le jeton de session Goodreads qu'une seule fois: dans l'appel vers l'API Goodreads", () => {
    expect((code.match(/m\[1\]/g) ?? []).length).toBe(1);
    expect(code).toContain('"authorization":m[1]');
    expect(code).toContain('fetch(E,{method:"POST",headers:hd');
  });
});

describe("script automatique (userscript)", () => {
  const token = generateToken();
  const script = buildUserscript("https://betterread.example", token);

  it("a un en-tête de script valide, limité à goodreads.com, sans privilèges supplémentaires", () => {
    expect(script.startsWith("// ==UserScript==")).toBe(true);
    expect(script).toContain("// @match        https://www.goodreads.com/*");
    expect(script).toContain("// @grant        none");
    expect(script).toContain("// ==/UserScript==");
    expect(script).not.toMatch(/@grant\s+GM_|@connect/);
  });

  it("est du JavaScript valide", () => {
    const body = script.slice(script.indexOf("// ==/UserScript==") + "// ==/UserScript==".length);
    expect(() => new Function(body)).not.toThrow();
  });

  it("partage le même cœur que le favori (une seule logique à maintenir)", () => {
    const fav = decodeURIComponent(buildBookmarklet("https://betterread.example", token).replace("javascript:", ""));
    const core = (s: string) => s.slice(s.indexOf("const A="), s.indexOf("async function brSync")).replace(/\s+/g, "");
    expect(core(script)).toBe(core(fav));
    expect(script).toContain("if(q.url!==E)continue");
    expect(script).toContain("html:C(await f.text())");
  });

  it("relit toute la bibliothèque seulement quand BetterRead le demande (#brsync-full), à la 1re exécution", () => {
    expect(script).toContain('const full=location.hash==="#brsync-full"');
    expect(script).toContain("full:first&&full");
    expect(script).toContain("n<=30"); // plafond de pages: pas de boucle sans fin
    expect(script).toContain("/^https:\\/\\/www\\.goodreads\\.com\\//.test(o.listUrl)"); // adresse du serveur contrôlée
  });

  it("ne ferme que la fenêtre ouverte par BetterRead, et seulement si tout a réussi", () => {
    expect(script).toContain('window.name==="brsync"');
    expect(script).toContain("if(popup&&R.ok)setTimeout(()=>window.close()");
  });

  it("n'envoie à BetterRead que les fiches livre et les étagères, jamais les autres pages", () => {
    expect(script).toContain("book\\/show");
    expect(script).toContain("review\\/list");
    expect(script).toContain("ingest:first&&ingestable");
  });

  it("ne s'exécute qu'une fois à la fois, et seulement onglet visible", () => {
    expect(script).toContain("if(busy)return");
    expect(script).toContain('document.visibilityState==="visible"');
  });
});

describe("enregistreur", () => {
  const link = buildRecorder("https://betterread.example", generateToken());
  const code = decodeURIComponent(link.replace("javascript:", ""));

  it("est du JavaScript valide sur une seule ligne", () => {
    expect(link).not.toMatch(/\s/);
    expect(() => new Function(code)).not.toThrow();
  });

  it("n'enregistre aucun en-tête (ni cookie ni jeton) et ignore ses propres appels", () => {
    expect(code).not.toMatch(/headers\.get|getAllResponseHeaders|getResponseHeader|document\.cookie/);
    expect(code).toContain("u.indexOf(A)!==0"); // ne se loggue pas lui-même
  });

  it("se désinstalle au deuxième clic et envoie un enregistrement", () => {
    expect(code).toContain("window.fetch=S.f");
    expect(code).toContain("navigator.sendBeacon=S.b");
    expect(code).toContain('kind:"recording"');
  });

  it("relève aussi les adresses réseau (utile si un appel échappe à l'interception)", () => {
    expect(code).toContain('performance.getEntriesByType("resource")');
    expect(code).toContain("resources:res");
  });
});
