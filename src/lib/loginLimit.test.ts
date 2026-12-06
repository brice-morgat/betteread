import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
vi.mock("./db", () => ({ db: { user: { findUnique: (a: unknown) => findUnique(a) } } }));

import { clientIp } from "./clientIp";
import { checkCredentials } from "./credentials";
import { LOGIN_WINDOW_MS, loginLimiter, startLoginAttempt } from "./loginLimit";
import { RateLimiter } from "./rateLimit";

beforeEach(() => loginLimiter.clear());
afterEach(() => vi.unstubAllEnvs());

const fail = (email: string, ip: string | null, n: number, now = 0) =>
  Array.from({ length: n }, () => startLoginAttempt(email, ip, now));

describe("limite des essais de connexion", () => {
  it("bloque après 5 échecs, sans bloquer le propriétaire depuis une autre adresse", () => {
    fail("a@x.fr", "1.1.1.1", 5);
    expect(startLoginAttempt("a@x.fr", "1.1.1.1", 0)).toBeNull();
    expect(startLoginAttempt("a@x.fr", "2.2.2.2", 0)).not.toBeNull();
    expect(startLoginAttempt("a@x.fr", "1.1.1.1", LOGIN_WINDOW_MS)).not.toBeNull();
  });

  it("une adresse seule ne peut pas atteindre le plafond d'un email", () => {
    fail("a@x.fr", "1.1.1.1", 500);
    expect(startLoginAttempt("a@x.fr", "2.2.2.2", 0)).not.toBeNull();
  });

  it("limite l'essai de nombreux comptes depuis une adresse", () => {
    for (let i = 0; i < 30; i++) fail(`${i}@x.fr`, "1.1.1.1", 1);
    expect(startLoginAttempt("autre@x.fr", "1.1.1.1", 0)).toBeNull();
  });

  it("ne compte pas les connexions réussies", () => {
    for (let i = 0; i < 100; i++) startLoginAttempt("a@x.fr", "1.1.1.1", 0)!.succeeded();
    expect(startLoginAttempt("a@x.fr", "1.1.1.1", 0)).not.toBeNull();
  });

  it("sans adresse fiable, limite par email et jamais globalement", () => {
    fail("a@x.fr", null, 20);
    expect(startLoginAttempt("a@x.fr", null, 0)).toBeNull();
    expect(startLoginAttempt("b@x.fr", null, 0)).not.toBeNull();
  });
});

describe("RateLimiter", () => {
  it("borne le nombre de clés gardées", () => {
    const l = new RateLimiter(1000, 2);
    for (const k of ["a", "b", "c"]) l.add(k, 0);
    expect(l.isBlocked("a", 1, 0)).toBe(false);
    expect(l.isBlocked("c", 1, 0)).toBe(true);
  });
});

describe("clientIp", () => {
  const h = (v: string) => new Headers({ "x-forwarded-for": v });

  it("ignore l'en-tête sans TRUST_PROXY", () => {
    vi.stubEnv("TRUST_PROXY", "");
    expect(clientIp(h("1.2.3.4"))).toBeNull();
  });

  it("prend la valeur ajoutée par le proxy et regroupe les IPv6 par /64", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    expect(clientIp(h("9.9.9.9, 1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(h("::ffff:1.2.3.4"))).toBe("1.2.3.4");
    expect(clientIp(h("2001:db8::1"))).toBe(clientIp(h("2001:db8:0:0:ffff::2")));
  });
});

describe("checkCredentials", () => {
  const request = new Request("http://localhost/api/auth/callback/credentials", { method: "POST" });
  const good = { email: "A@x.fr", password: "motdepasse" };

  it("accepte le bon mot de passe, puis bloque après trop d'échecs", async () => {
    findUnique.mockResolvedValue({ id: "u1", email: "a@x.fr", name: null, passwordHash: bcrypt.hashSync("motdepasse", 4) });
    expect(await checkCredentials(good, request)).toMatchObject({ id: "u1" });
    for (let i = 0; i < 20; i++) expect(await checkCredentials({ ...good, password: "mauvais-mdp" }, request)).toBeNull();
    findUnique.mockClear();
    expect(await checkCredentials(good, request)).toBe("rate-limited");
    expect(findUnique).not.toHaveBeenCalled();
  });
});
