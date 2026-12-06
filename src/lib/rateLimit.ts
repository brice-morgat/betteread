/**
 * Limiteur en mémoire (fenêtre fixe). Suffisant pour UN seul processus serveur: les compteurs repartent de zéro
 * au redémarrage et ne sont pas partagés entre plusieurs instances.
 */
export class RateLimiter {
  private entries = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private windowMs: number,
    private maxKeys = 10_000, // borne la mémoire face à des clés inventées en masse
  ) {}

  private live(key: string, now: number) {
    const e = this.entries.get(key);
    if (e && e.resetAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }

  isBlocked(key: string, limit: number, now = Date.now()): boolean {
    return (this.live(key, now)?.count ?? 0) >= limit;
  }

  add(key: string, now = Date.now()): void {
    const e = this.live(key, now);
    if (e) {
      e.count++;
      return;
    }
    if (this.entries.size >= this.maxKeys) this.evict(now);
    this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  /** Annule un essai compté d'avance qui s'est révélé légitime. */
  refund(key: string, now = Date.now()): void {
    const e = this.live(key, now);
    if (e && --e.count <= 0) this.entries.delete(key);
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private evict(now: number) {
    for (const [k, e] of this.entries) if (e.resetAt <= now) this.entries.delete(k);
    // Toujours plein: on retire les plus anciennes (une Map garde l'ordre d'insertion).
    for (const k of this.entries.keys()) {
      if (this.entries.size < this.maxKeys) break;
      this.entries.delete(k);
    }
  }
}
