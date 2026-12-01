import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ db: {} }));

import { APPSYNC_URL } from "./goodreadsApi";
import { buildShelveRequest, SHELF_NAME, verifyShelveResult } from "./syncOps";

const ok = (shelf: string) => JSON.stringify({ data: { shelveBook: { shelving: { shelf: { name: shelf } } } } });

describe("buildShelveRequest", () => {
  const req = buildShelveRequest("op1", "kca://book/amzn1.gr.book.v3.X", "currently-reading");

  it("vise uniquement l'API connue de Goodreads, en POST", () => {
    expect(req.url).toBe(APPSYNC_URL);
    expect(req.method).toBe("POST");
  });

  it("envoie la mutation ShelveBook avec l'identifiant interne et l'étagère", () => {
    expect(req.body.operationName).toBe("ShelveBook");
    expect(req.body.variables).toEqual({ input: { id: "kca://book/amzn1.gr.book.v3.X", shelfName: "currently-reading" } });
    expect(req.body.query).toContain("mutation ShelveBook");
    expect(req.body.query).toContain("shelveBook(input: $input)");
  });

  it("ne contient aucun jeton ni cookie", () => {
    expect(JSON.stringify(req)).not.toMatch(/jwt|token|cookie|authorization/i);
  });
});

describe("SHELF_NAME", () => {
  it("convertit les statuts BetterRead en noms d'étagères Goodreads", () => {
    expect(SHELF_NAME).toEqual({ "to-read": "to-read", reading: "currently-reading", read: "read" });
  });
});

describe("verifyShelveResult", () => {
  it("réussi seulement si l'étagère renvoyée est celle demandée", () => {
    expect(verifyShelveResult(200, ok("read"), "read")).toEqual({ state: "done" });
  });

  it("refuse (définitivement) une réponse avec une autre étagère", () => {
    expect(verifyShelveResult(200, ok("to-read"), "read").state).toBe("failed");
  });

  it("refuse une erreur GraphQL, avec son message", () => {
    const body = JSON.stringify({ errors: [{ message: "Book not found" }], data: null });
    expect(verifyShelveResult(200, body, "read")).toEqual({ state: "failed", error: "Book not found" });
  });

  it.each([0, 429, 500, 503])("garde l'opération pour plus tard si Goodreads répond %i", (s) => {
    expect(verifyShelveResult(s, "", "read").state).toBe("retry");
  });

  it.each([401, 403])("garde l'opération et explique quand la session est refusée (%i)", (s) => {
    const r = verifyShelveResult(s, "{}", "read");
    expect(r.state).toBe("retry");
    expect(r).toMatchObject({ error: expect.stringContaining("rouvrez Goodreads") });
  });

  it("refuse une réponse illisible", () => {
    expect(verifyShelveResult(200, "<html>captcha</html>", "read").state).toBe("failed");
  });

  it("ne considère jamais « fait » une réponse vide", () => {
    expect(verifyShelveResult(200, "{}", "read").state).toBe("failed");
  });
});
