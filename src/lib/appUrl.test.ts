import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicOrigin } from "./appUrl";

const req = new Request("http://localhost:3000/api/x", {
  headers: { host: "livres.example.fr", "x-forwarded-proto": "https" },
});

beforeEach(() => {
  for (const name of ["APP_URL", "AUTH_URL", "TRUST_PROXY"]) vi.stubEnv(name, "");
});
afterEach(() => vi.unstubAllEnvs());

describe("publicOrigin", () => {
  it("préfère APP_URL", () => {
    vi.stubEnv("APP_URL", "https://public.example.fr/");
    expect(publicOrigin(req)).toBe("https://public.example.fr");
  });

  it("suit les en-têtes du proxy seulement s'il est déclaré fiable", () => {
    expect(publicOrigin(req)).toBe("http://livres.example.fr");
    vi.stubEnv("TRUST_PROXY", "true");
    expect(publicOrigin(req)).toBe("https://livres.example.fr");
  });

  it("ignore une APP_URL invalide", () => {
    vi.stubEnv("APP_URL", "livres.example.fr");
    expect(publicOrigin(new Request("http://localhost:3000/api/x"))).toBe("http://localhost:3000");
  });
});
