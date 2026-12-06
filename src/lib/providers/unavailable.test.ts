import { afterEach, describe, expect, it, vi } from "vitest";
import { getBookById } from "./aggregate";
import { googleBooks } from "./googlebooks";
import { ProviderUnavailableError } from "./http";

const answer = (status: number, body: unknown = {}) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

afterEach(() => vi.unstubAllGlobals());

describe("getBookById", () => {
  it.each(["gb_abc", "ol_OL1W", "isbn_9780441013593"])("signale une panne pour %s", async (id) => {
    answer(503);
    await expect(getBookById(id)).rejects.toThrow(ProviderUnavailableError);
  });

  it("renvoie null quand le livre n'existe vraiment pas", async () => {
    answer(404);
    await expect(getBookById("gb_abc")).resolves.toBeNull();
    answer(200, { items: [], docs: [] });
    await expect(getBookById("isbn_9780441013593")).resolves.toBeNull();
  });

  it.each([400, 410, 422])("traite le refus définitif %i comme un livre introuvable", async (status) => {
    answer(status);
    await expect(getBookById("gb_abc")).resolves.toBeNull();
    await expect(getBookById("isbn_9780441013593")).resolves.toBeNull();
  });

  it("une clé Google invalide n'est pas un livre introuvable, et n'apparaît pas dans l'erreur", async () => {
    answer(400, { error: { message: "API key not valid. Please pass a valid API key." } });
    await expect(getBookById("gb_abc")).rejects.toThrow(ProviderUnavailableError);
    vi.stubEnv("GOOGLE_BOOKS_API_KEY", "secret-de-test");
    await expect(googleBooks.search("x")).rejects.toThrow(/^(?!.*secret-de-test)/);
    vi.unstubAllEnvs();
  });

  it("reste prudent si l'autre fournisseur est seulement en panne", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      new Response("{}", { status: url.includes("googleapis") ? 400 : 503 }),
    );
    await expect(getBookById("isbn_9780441013593")).rejects.toThrow(ProviderUnavailableError);
  });
});
