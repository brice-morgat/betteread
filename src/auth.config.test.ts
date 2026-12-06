import { describe, expect, it } from "vitest";
import { authConfig } from "./auth.config";

const check = (path: string) =>
  authConfig.callbacks.authorized({
    auth: null,
    request: { nextUrl: new URL(path, "http://localhost") },
  } as unknown as Parameters<typeof authConfig.callbacks.authorized>[0]);

describe("authorized, sans session", () => {
  it("répond 401 aux API au lieu de rediriger", () => {
    expect((check("/api/notes") as Response).status).toBe(401);
  });

  it("laisse les pages être redirigées vers /login", () => {
    expect(check("/lists")).toBe(false);
    expect(check("/login")).toBe(true);
  });
});
