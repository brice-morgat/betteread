// Service worker BetterRead.
// - Ressources statiques (/_next/static): cache d'abord.
// - Pages personnelles (Découvrir, Mes listes, Réglages, fiches livre): réseau d'abord, copie locale en secours hors ligne,
//   pour pouvoir relire et écrire ses notes sans connexion.
// - Le cache des pages est vidé dès qu'on atteint /login (déconnexion): il contient des données personnelles.
const STATIC = "betterread-static-v1";
const PAGES = "betterread-pages-v2";

// Page de secours hors ligne (habillée, sans dépendance: couleurs via le thème système).
const OFFLINE_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Hors ligne - BetterRead</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;background:#faf8f5;color:#1c1917}
@media (prefers-color-scheme:dark){body{background:#0f0e0d;color:#f5f2ee}}
h1{font-family:ui-serif,Georgia,serif;font-size:1.5rem;margin:0}
p{margin:0;max-width:22rem;opacity:.75;line-height:1.5}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:12px;background:#b4532a;color:#fff;text-decoration:none;font-weight:600}
</style></head><body>
<h1>Vous êtes hors ligne</h1>
<p>Cette page n'est pas encore enregistrée sur l'appareil. Ouvrez-la une fois avec du réseau pour la retrouver ici.</p>
<a href="/lists">Mes listes</a>
</body></html>`;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

const isCacheablePage = (url) =>
  url.pathname === "/" ||
  url.pathname === "/lists" ||
  url.pathname === "/settings" ||
  url.pathname.startsWith("/book/");

self.addEventListener("push", (event) => {
  let data = { title: "BetterRead", body: "" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data ? event.data.text() : "";
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/192",
      badge: "/icons/192",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((clients) => {
      const existing = clients.find((c) => new URL(c.url).pathname === new URL(url, self.location.origin).pathname);
      if (existing) return existing.focus();
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            const copy = res.clone();
            caches.open(STATIC).then((c) => c.put(request, copy));
            return res;
          }),
      ),
    );
    return;
  }

  if (request.mode === "navigate") {
    if (url.pathname === "/login") {
      event.waitUntil(caches.delete(PAGES));
      return;
    }
    if (!isCacheablePage(url)) return;
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Seulement les vraies pages (pas les redirections vers /login).
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(request).then(
            (hit) =>
              hit ||
              new Response(OFFLINE_HTML, {
                status: 503,
                headers: { "Content-Type": "text/html; charset=utf-8" },
              }),
          ),
        ),
    );
  }
});
