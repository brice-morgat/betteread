import { describe, expect, it } from "vitest";
import { checkShelfOwner, parseGoodreadsUserId } from "./goodreadsAccount";

const shelf = (path: string) => `https://www.goodreads.com/review/list${path}?shelf=all`;

describe("parseGoodreadsUserId", () => {
  it.each([
    ["123", "123"],
    ["https://www.goodreads.com/user/show/123-jane-doe", "123"],
    ["goodreads.com/review/list/123?shelf=read", "123"],
    ["https://www.goodreads.com/book/show/123", null],
    ["https://example.com/user/show/123", null],
    ["abc", null],
  ])("%s -> %s", (input, id) => expect(parseGoodreadsUserId(input)).toBe(id));
});

describe("checkShelfOwner", () => {
  const confirmed = { id: "1", confirmed: true };

  it("refuse l'étagère d'un autre compte, même pendant la synchro complète", () => {
    expect(checkShelfOwner(confirmed, shelf("/2"), false).ok).toBe(false);
    expect(checkShelfOwner(confirmed, shelf("/2"), true).ok).toBe(false);
    expect(checkShelfOwner(confirmed, shelf(""), true).ok).toBe(false);
  });

  it("accepte l'étagère du compte confirmé", () => {
    expect(checkShelfOwner(confirmed, shelf("/1-jane"), false)).toEqual({ ok: true });
  });

  it("n'importe rien d'un compte seulement repéré", () => {
    expect(checkShelfOwner({ id: "1", confirmed: false }, shelf("/1"), true)).toMatchObject({ ok: false, suggest: null });
  });

  it("ne propose jamais un compte depuis une simple visite", () => {
    expect(checkShelfOwner({ id: null, confirmed: false }, shelf("/2"), false)).toMatchObject({ ok: false, suggest: null });
  });

  it("propose le compte pendant la synchro complète, sans importer", () => {
    expect(checkShelfOwner({ id: null, confirmed: false }, shelf("/7"), true)).toMatchObject({ ok: false, suggest: "7" });
  });
});
