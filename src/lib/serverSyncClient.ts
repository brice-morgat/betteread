/** Demande au serveur de synchroniser Goodreads; renvoie toujours un message affichable. */
export async function runServerSync(): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("/api/sync/goodreads/run", { method: "POST" });
    if (res.ok) return await res.json();
    return { ok: false, message: res.status === 401 ? "Reconnectez-vous à BetterRead." : "La synchro a échoué." };
  } catch {
    return { ok: false, message: "Pas de connexion au serveur." };
  }
}
