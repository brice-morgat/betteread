// Captures d'écran de l'interface sur une instance de TEST isolée (port 3107, base temporaire, réseau bouchonné).
// Usage: npm run ui:shots [-- --out <dossier>] [--reuse] [--keep] [--dev-url http://localhost:3000]
// Voir docs/OUTILS.md. N'utilise jamais prisma/dev.db, le port 3000 ni le dossier .next.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3107;
const DIST = ".next-test-shots";
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT = path.resolve(opt("out") ?? path.join(os.tmpdir(), "betteread-shots", stamp));
const DEV_URL = opt("dev-url");
const BASE = DEV_URL ?? `http://127.0.0.1:${PORT}`;
const localOrigin = new URL(BASE).origin;

const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, isMobile: false, hasTouch: true },
  pc: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
};
const THEMES = ["light", "dark", "color"];
// Combinaisons (viewport, thème): téléphone x 3 thèmes, tablette et PC en clair.
const COMBOS = [
  ...THEMES.map((t) => ["phone", t]),
  ["tablet", "light"],
  ["pc", "light"],
];

function findBrowser() {
  const pf = process.env.PROGRAMFILES ?? "C:\\Program Files";
  const pf86 = process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA ?? "";
  const candidates = [
    process.env.CHROME_PATH,
    path.join(pf, "Google/Chrome/Application/chrome.exe"),
    path.join(pf86, "Google/Chrome/Application/chrome.exe"),
    local && path.join(local, "Google/Chrome/Application/chrome.exe"),
    path.join(pf86, "Microsoft/Edge/Application/msedge.exe"),
    path.join(pf, "Microsoft/Edge/Application/msedge.exe"),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("Chrome/Edge introuvable. Définissez CHROME_PATH.");
  return found;
}

const portFree = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });

function run(label, file, argv, env) {
  console.log(`> ${label}`);
  const r = spawnSync(process.execPath, [file, ...argv], { cwd: ROOT, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${label} a échoué (code ${r.status}):\n${(r.stdout ?? "").slice(-2000)}\n${(r.stderr ?? "").slice(-2000)}`);
  return r.stdout;
}

async function waitFor(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error(`Le serveur ne répond pas sur ${url}`);
}

// --- contrôles exécutés dans la page ---
function pageChecks({ touch }) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  const sel = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    else if (typeof el.className === "string" && el.className.trim()) s += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    const t = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return t ? `${s} "${t}"` : s;
  };
  const overflowX = document.documentElement.scrollWidth > window.innerWidth;
  const interactive = [...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button]")].filter(visible);
  const small = touch
    ? interactive
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 43.5 || r.height < 43.5)
        .map(({ el, r }) => `${sel(el)} (${Math.round(r.width)}x${Math.round(r.height)})`)
    : [];
  const smallFont = [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea")]
    .filter(visible)
    .map((el) => ({ el, fs: parseFloat(getComputedStyle(el).fontSize) }))
    .filter(({ fs }) => fs < 16)
    .map(({ el, fs }) => `${sel(el)} (${fs}px)`);
  return { overflowX, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, small, smallFont };
}

const shots = []; // {file, note}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const pages = DEV_URL ? [{ name: "login", path: "/login", auth: false }] : null;
  let seed = null;

  if (!DEV_URL) {
    if (!(await portFree(PORT))) throw new Error(`Le port ${PORT} est déjà occupé: arrêt (rien n'est tué).`);
    tmpDb = fs.mkdtempSync(path.join(os.tmpdir(), "betteread-shots-db-"));
    fs.closeSync(fs.openSync(path.join(tmpDb, "shots.db"), "wx"));
    const dbUrl = `file:${path.join(tmpDb, "shots.db").replace(/\\/g, "/")}`;
    const env = {
      ...process.env,
      DATABASE_URL: dbUrl,
      AUTH_SECRET: "ui-shots-secret-0123456789-abcdefghijklmnop",
      AUTH_URL: BASE,
      AUTH_TRUST_HOST: "true",
      NEXT_DIST_DIR: DIST,
      NEXT_TELEMETRY_DISABLED: "1",
    };
    delete env.NODE_OPTIONS;
    const nextBin = path.join(ROOT, "node_modules/next/dist/bin/next");
    const distOk = fs.existsSync(path.join(ROOT, DIST, "BUILD_ID"));
    if (flag("reuse") && distOk) console.log(`Build existant réutilisé (${DIST}).`);
    else run(`next build (${DIST})`, nextBin, ["build"], env);
    run("prisma migrate deploy", path.join(ROOT, "node_modules/prisma/build/index.js"), ["migrate", "deploy"], env);
    seed = JSON.parse(run("seed", path.join(ROOT, "scripts/ui-shots.seed.mjs"), [], env).trim().split("\n").pop());

    console.log(`> next start -p ${PORT}`);
    const serverLog = [];
    server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: ROOT,
      env: { ...env, NODE_OPTIONS: `--require ${path.join(ROOT, "scripts/ui-shots.stub.cjs").replace(/\\/g, "/")}` },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (d) => serverLog.push(String(d)));
    server.stderr.on("data", (d) => serverLog.push(String(d)));
    server.on("exit", () => (serverExited = true));
    try {
      await waitFor(`${BASE}/login`, 90_000);
    } catch (e) {
      throw new Error(`${e.message}\n${serverLog.join("").slice(-2000)}`);
    }
    serverLogRef = serverLog;
  }

  const allPages = pages ?? [
    { name: "login", path: "/login", auth: false },
    { name: "decouvrir", path: "/", auth: true },
    { name: "lists", path: "/lists", auth: true },
    { name: "book-chapitres", path: `/book/${seed.ids.chapters}`, auth: true },
    { name: "book-lu", path: `/book/${seed.ids.read}`, auth: true },
    { name: "settings", path: "/settings", auth: true },
    { name: "profile", path: "/profile", auth: true },
    { name: "friends", path: "/friends", auth: true },
    { name: "stats", path: "/stats", auth: true },
  ];

  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  try {
    // Connexion une seule fois, par le formulaire (évite le limiteur d'essais), puis réutilisation de la session.
    let storageState = null;
    if (seed) {
      const ctx = await browser.newContext(VIEWPORTS.phone);
      const p = await ctx.newPage();
      await p.goto(`${BASE}/login`);
      await p.fill('input[name="email"]', seed.email);
      await p.fill('input[name="password"]', seed.password);
      await Promise.all([p.waitForURL((u) => u.pathname === "/", { timeout: 30_000 }), p.click('button:has-text("Se connecter")')]);
      storageState = await ctx.storageState();
      await ctx.close();
      console.log("Connecté via le formulaire /login.");
    }

    for (const [vp, theme] of COMBOS) {
      if (DEV_URL && vp !== "phone" && theme !== "light") continue;
      const touch = VIEWPORTS[vp].hasTouch;
      for (const pg of allPages) {
        const ctx = await browser.newContext({ ...VIEWPORTS[vp], ...(pg.auth && storageState ? { storageState } : {}) });
        if (!DEV_URL) {
          await ctx.route(/^https?:\/\//, (route) =>
            new URL(route.request().url()).origin === localOrigin ? route.continue() : route.fulfill({ status: 204 }),
          );
        }
        await ctx.addCookies([{ name: "br_theme", value: theme, url: BASE }]);
        const page = await ctx.newPage();
        const events = [];
        page.on("console", (m) => {
          if (m.type() === "error" || m.type() === "warning") events.push(`console.${m.type()}: ${m.text().slice(0, 200)}`);
        });
        page.on("pageerror", (e) => events.push(`pageerror: ${String(e.message).slice(0, 200)}`));
        page.on("requestfailed", (r) => events.push(`requestfailed: ${r.url().slice(0, 120)} (${r.failure()?.errorText})`));
        page.on("response", (r) => {
          if (r.status() >= 400) events.push(`http ${r.status()}: ${r.url().slice(0, 120)}`);
        });
        const base = `${pg.name}__${vp}__${theme}`;
        try {
          const resp = await page.goto(BASE + pg.path, { waitUntil: "domcontentloaded", timeout: 30_000 });
          if (new URL(page.url()).pathname !== pg.path) throw new Error("Page redirigée vers " + page.url());
          if (resp && resp.status() >= 400) events.push(`PAGE http ${resp.status()}`);
          await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 10_000 });
          await page.screenshot({ path: path.join(OUT, `${base}.png`), timeout: 15_000 });
          await page.screenshot({ path: path.join(OUT, `${base}__full.png`), fullPage: true, timeout: 15_000 });
          const checks = await page.evaluate(pageChecks, { touch });
          shots.push({ base, url: pg.path, checks, events });
        } catch (e) {
          shots.push({ base, url: pg.path, checks: null, events: [...events, `ERREUR capture: ${e.message.split("\n")[0]}`] });
        }
        await ctx.close();
      }
      console.log(`Captures ${vp}/${theme} faites.`);
    }

    if (seed) await scenarios(browser, storageState, seed);
  } finally {
    await browser.close();
  }
}

async function scenarios(browser, storageState, seed) {
  const ctx = await browser.newContext({ ...VIEWPORTS.phone, storageState });
  ctx.setDefaultTimeout(10_000);
  await ctx.addCookies([{ name: "br_theme", value: "light", url: BASE }]);
  const page = await ctx.newPage();
  const url = `${BASE}/book/${seed.ids.chapters}`;
  const snap = async (name, fn) => {
    try {
      await fn();
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, `scenario-${name}.png`), fullPage: true });
      shots.push({ base: `scenario-${name}`, url: "(scénario)", checks: null, events: [] });
    } catch (e) {
      shots.push({ base: `scenario-${name}`, url: "(scénario)", checks: null, events: [`ERREUR scénario: ${e.message.split("\n")[0]}`] });
    }
  };
  const load = async () => {
    await page.goto(url, { waitUntil: "domcontentloaded" });
  };
  page.on("dialog", (d) => d.accept());

  await load();
  await snap("chapitre-verrouille-confirme", async () => {
    await page.locator('[data-chapter="9"]').first().click({ timeout: 8000 });
    await page.getByRole("dialog").waitFor();
  });
  await load();
  await snap("panneau-chapitre", async () => {
    await page.locator('[data-chapter="6"]').first().click({ timeout: 8000 });
    await page.getByRole("dialog").waitFor();
  });
  await load();
  await snap("section-masquee", async () => {
    await page.locator('section button[aria-expanded="true"]').first().click({ timeout: 8000 });
  });
  await page.goto(BASE + "/stats");
  await snap("seance-enregistree", async () => {
    await page.getByRole("button", { name: "Ajouter une séance" }).click();
    await page.getByRole("button", { name: "Enregistrer ma séance" }).click();
    await page.getByRole("status").filter({ hasText: "30 min de lecture enregistrées" }).waitFor();
    await page.getByText("Lecture libre", { exact: true }).last().waitFor();
  });
  await ctx.close();
}

function writeIndex() {
  const lines = ["# Captures BetterRead", "", `Généré le ${new Date().toISOString()} - ${BASE}`, ""];
  lines.push("Pour chaque page: `<page>__<viewport>__<theme>.png` (première vue) et `...__full.png` (page entière).", "");
  lines.push("| Capture | Débordement horizontal | Cibles tactiles < 44 px | Champs < 16 px | Erreurs console/réseau |", "|---|---|---|---|---|");
  for (const s of shots) {
    const c = s.checks;
    lines.push(
      `| ${s.base} (${s.url}) | ${c ? (c.overflowX ? `OUI (${c.scrollWidth} > ${c.innerWidth})` : "non") : "-"} | ${c ? c.small.length : "-"} | ${c ? c.smallFont.length : "-"} | ${s.events.length} |`,
    );
  }
  lines.push("", "## Détails", "");
  for (const s of shots) {
    const c = s.checks;
    const parts = [];
    if (c?.overflowX) parts.push(`- Débordement horizontal: scrollWidth ${c.scrollWidth} > ${c.innerWidth}`);
    if (c?.small.length) parts.push(`- Cibles < 44x44 (15 premières sur ${c.small.length}):`, ...c.small.slice(0, 15).map((x) => `  - ${x}`));
    if (c?.smallFont.length) parts.push("- Champs avec police < 16 px:", ...c.smallFont.slice(0, 15).map((x) => `  - ${x}`));
    const ev = [...new Set(s.events)];
    if (ev.length) parts.push("- Événements:", ...ev.slice(0, 15).map((x) => `  - ${x}`));
    if (parts.length) lines.push(`### ${s.base}`, ...parts, "");
  }
  fs.writeFileSync(path.join(OUT, "index.md"), lines.join("\n"));
}

let server = null;
let serverExited = false;
let serverLogRef = [];
let tmpDb = null;

function cleanup() {
  try {
    if (server && !serverExited) server.kill();
  } catch {}
  if (!DEV_URL) {
    if (!flag("keep")) fs.rmSync(path.join(ROOT, DIST), { recursive: true, force: true });
  }
  if (tmpDb) fs.rmSync(tmpDb, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    cleanup();
    process.exit(130);
  });
}

let code = 0;
try {
  await main();
  if (shots.some((shot) => shot.checks?.overflowX || shot.events.some((event) => /^(ERREUR|PAGE http|pageerror:)/.test(event)))) code = 1;
} catch (e) {
  console.error(e.message ?? e);
  code = 1;
} finally {
  try {
    writeIndex();
  } catch {}
  if (server && serverLogRef.length) fs.writeFileSync(path.join(OUT, "server.log"), serverLogRef.join(""));
  // Laisse le temps au serveur de libérer le fichier SQLite avant suppression.
  if (server && !serverExited) {
    server.kill();
    await new Promise((r) => setTimeout(r, 1000));
  }
  cleanup();
}
console.log(`Captures: ${OUT}`);
process.exit(code);
