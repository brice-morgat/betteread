// Service worker BetterRead.
// - Ressources statiques (/_next/static): cache d'abord.
// - Pages personnelles (Mes listes, fiches livre): réseau d'abord, copie locale en secours hors ligne,
//   pour pouvoir relire et écrire ses notes sans connexion.
// - Le cache des pages est vidé dès qu'on atteint /login (déconnexion): il contient des données personnelles.
const STATIC = "betterread-static-v1";
const PAGES = "betterread-pages-v1";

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

const isCacheablePage = (url) => url.pathname === "/lists" || url.pathname.startsWith("/book/");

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
              new Response("Cette page n'est pas disponible hors ligne. Ouvrez-la une fois avec du réseau.", {
                status: 503,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
              }),
          ),
        ),
    );
  }
});
