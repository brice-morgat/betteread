// Bouchon réseau pour les captures: toute requête sortante du serveur vers un hôte externe répond 404.
// Chargé par `NODE_OPTIONS=--require`. Les pages doivent alors s'afficher depuis la base seule.
const realFetch = globalThis.fetch;
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

globalThis.fetch = async function stubbedFetch(input, init) {
  let host = "";
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    host = new URL(raw).hostname;
  } catch {
    return realFetch(input, init);
  }
  if (LOCAL.has(host)) return realFetch(input, init);
  return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
};
