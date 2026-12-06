// Au clic seulement: lit les cookies de goodreads.com et les envoie à l'adresse BetterRead du code de connexion.
const status = document.getElementById("status");
const input = document.getElementById("code");

chrome.storage.local.get("code").then(({ code }) => {
  if (code) input.value = code;
});

/** «https://mon-serveur#brsync_…»: adresse du serveur et jeton personnel. */
function parseCode(code) {
  const [address, token] = code.trim().split("#");
  if (!token?.startsWith("brsync_")) throw new Error("code de connexion incomplet.");
  const url = new URL(address);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("adresse refusée: la session ne part qu'en HTTPS (ou vers votre propre ordinateur).");
  }
  return { url, token };
}

document.getElementById("send").addEventListener("click", async () => {
  try {
    const { url, token } = parseCode(input.value);
    // Doit être demandé directement depuis le clic.
    const granted = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] });
    if (!granted) throw new Error("autorisation d'accès à votre serveur refusée.");

    const all = await chrome.cookies.getAll({ url: "https://www.goodreads.com/" });
    // jwt_token expire en quelques minutes: inutile de l'envoyer.
    const cookies = all.filter((c) => c.name !== "jwt_token").map(({ name, value }) => ({ name, value }));
    if (!cookies.some((c) => /session|at-main|x-main/i.test(c.name))) {
      throw new Error("aucune session Goodreads: connectez-vous à goodreads.com dans ce même profil.");
    }

    status.textContent = "Envoi…";
    const res = await fetch(new URL("/api/sync/goodreads/session", url), {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ cookies }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `refus du serveur (code ${res.status}).`);
    await chrome.storage.local.set({ code: input.value.trim() });
    status.textContent = data.message;
  } catch (e) {
    status.textContent = "Échec : " + e.message;
  }
});
