/**
 * Adresse du client, pour limiter les essais.
 *
 * Les en-têtes `X-Forwarded-*` sont écrits par n'importe quel client: ils ne sont dignes de confiance que derrière le
 * proxy inverse fourni (Caddy, voir docker-compose.yml), qui les remplace, et seulement si l'application n'est pas
 * joignable sans passer par lui. D'où l'activation explicite par TRUST_PROXY=true. Sans elle, l'adresse est inconnue.
 */
export function clientIp(headers: Headers): string | null {
  if (process.env.TRUST_PROXY !== "true") return null;
  // La dernière valeur est celle ajoutée par notre proxy; les précédentes peuvent venir du client.
  const ip = headers.get("x-forwarded-for")?.split(",").pop()?.trim().toLowerCase();
  if (!ip) return null;
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  return ip.includes(":") ? ipv6Prefix(ip) : ip;
}

// Un abonné IPv6 dispose d'au moins un /64: on le compte comme une seule adresse.
function ipv6Prefix(ip: string): string {
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...zeros, ...right].slice(0, 4).join(":") + "::/64";
}
