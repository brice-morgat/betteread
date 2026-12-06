import { RateLimiter } from "./rateLimit";

/**
 * Limite des essais de connexion, sur 15 minutes. Seuls les échecs restent comptés.
 *
 * Avec une adresse client fiable:
 *  - 5 échecs par couple (adresse, email): une autre personne ne bloque pas le propriétaire du compte;
 *  - 30 échecs par adresse: freine l'essai d'un même mot de passe sur de nombreux comptes;
 *  - 50 échecs par email, toutes adresses confondues: freine une attaque répartie. Une adresse seule ne peut pas
 *    atteindre ce plafond (les essais bloqués ne comptent pas).
 * Sans adresse fiable (pas de proxy): seulement 20 échecs par email. Pas de compteur global, qui bloquerait tout le monde.
 */
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const loginLimiter = new RateLimiter(LOGIN_WINDOW_MS);

/** Compte un essai (avant la vérification, pour que des essais simultanés ne passent pas tous), ou le refuse. */
export function startLoginAttempt(email: string, ip: string | null, now = Date.now()) {
  const buckets: [key: string, limit: number][] = ip
    ? [
        [`pair:${ip}:${email}`, 5],
        [`ip:${ip}`, 30],
        [`email:${email}`, 50],
      ]
    : [[`email:${email}`, 20]];

  if (buckets.some(([key, limit]) => loginLimiter.isBlocked(key, limit, now))) return null;
  for (const [key] of buckets) loginLimiter.add(key, now);

  return {
    succeeded() {
      for (const [key] of buckets) {
        // La réussite efface les fautes de frappe de ce couple, pas les échecs sur les autres comptes.
        if (key.startsWith("pair:")) loginLimiter.reset(key);
        else loginLimiter.refund(key, now);
      }
    },
  };
}
