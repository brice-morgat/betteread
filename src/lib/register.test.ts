import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const user = { findUnique: vi.fn(), create: vi.fn() };
vi.mock("./db", () => ({ db: { user } }));
vi.mock("bcryptjs", () => ({ default: { hash: async () => "empreinte" } }));

const valid = { email: "a@x.fr", password: "motdepasse" };

// Module rechargé à chaque test: le limiteur repart de zéro.
async function post(body: object, ip = "1.1.1.1") {
  const { register } = await import("./register");
  return register(
    new Request("http://localhost/api/register", {
      method: "POST",
      headers: { "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv("TRUST_PROXY", "true");
  vi.stubEnv("INVITE_CODE", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("inscription", () => {
  it("est libre en développement sans code", async () => {
    expect((await post(valid)).status).toBe(201);
  });

  it("est fermée en production sans code", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await post(valid)).status).toBe(403);
    expect(user.create).not.toHaveBeenCalled();
  });

  it("exige le bon code quand il est configuré", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("INVITE_CODE", "sesame-ouvre-toi");
    expect((await post(valid)).status).toBe(403);
    expect((await post({ ...valid, invite: "sesame" })).status).toBe(403);
    expect(user.findUnique).not.toHaveBeenCalled();
    expect((await post({ ...valid, invite: " sesame-ouvre-toi " })).status).toBe(201);
  });

  it("répond 409, pas 500, si l'email est pris entre la vérification et la création", async () => {
    user.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    expect((await post(valid)).status).toBe(409);
  });

  it("limite les essais par adresse", async () => {
    vi.stubEnv("INVITE_CODE", "sesame-ouvre-toi");
    for (let i = 0; i < 10; i++) await post({ ...valid, invite: "faux" });
    expect((await post({ ...valid, invite: "sesame-ouvre-toi" })).status).toBe(429);
    expect((await post({ ...valid, invite: "sesame-ouvre-toi" }, "2.2.2.2")).status).toBe(201);
  });
});
