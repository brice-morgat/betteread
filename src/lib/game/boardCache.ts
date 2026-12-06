/**
 * Cache court du classement (30 s), partagé: un changement de réglages, un retrait d'ami ou un blocage le vide
 * entièrement, car le classement d'un lecteur contient aussi les autres.
 */
export const boardCache = new Map<string, { at: number; data: unknown }>();

export function clearLeaderboardCache(): void {
  boardCache.clear();
}
