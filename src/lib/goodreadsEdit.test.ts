import { describe, expect, it } from "vitest";
import {
  buildReviewSubmit,
  chunkPaths,
  extractProperty,
  findActionId,
  parseEditPage,
  parseFlight,
  sameText,
  submitConfirmed,
} from "./goodreadsEdit";
import { planReviewText } from "./goodreadsMerge";

const page = (row: string, scripts = "") =>
  `${scripts}<script>self.__next_f.push(${JSON.stringify([1, row])})</script><script>self.__next_f.push([1,"0:{}"])</script>`;

describe("page d'édition d'un avis", () => {
  const row = `1:{"readingSessions":[{"id":"s1","bookId":"kca://book/k1","state":"COMPLETED"}],"userFormattedText":"Très bon<br />livre &amp; \\"drôle\\"","initialPrivateNotes":"à moi","spoilerStatus":true,"isAlreadyOwned":false}`;

  it("lit le texte, les séances, les notes privées et les réglages", () => {
    expect(parseEditPage(page(row))).toMatchObject({
      bookId: "kca://book/k1",
      sessions: [{ id: "s1" }],
      reviewText: 'Très bon\nlivre & "drôle"',
      privateNotes: "à moi",
      spoiler: true,
      owned: false,
      addToFeed: true,
    });
  });

  it("saute une valeur nulle pour prendre la suivante du bon type, et sans avis donne un texte vide", () => {
    const text = `{"userFormattedText":null,"x":{"userFormattedText":"autre"}}`;
    expect(extractProperty(text, "userFormattedText", "string")).toBe("autre");
    expect(parseEditPage(page(`1:{"readingSessions":[],"bookId":"kca://book/k2","userFormattedText":null}`))?.reviewText).toBe("");
  });

  it("distingue «pas d'avis» d'une page où le champ n'a pas été lu", () => {
    expect(parseEditPage(page(`1:{"readingSessions":[],"bookId":"kca://book/k2","userFormattedText":null}`))?.reviewKnown).toBe(true);
    expect(parseEditPage(page(`1:{"readingSessions":[],"bookId":"kca://book/k2"}`))?.reviewKnown).toBe(false);
  });

  it("refuse une page qui n'est pas l'éditeur", () => {
    expect(parseFlight("<html></html>")).toBeNull();
    expect(parseEditPage(page(`1:{"rien":true}`))).toBeNull();
  });

  it("retrouve l'identifiant de la sauvegarde parmi les scripts, ignore ceux qui ne servent pas", () => {
    const html =
      page(row) +
      `<script src="/_next/static/chunks/webpack-1.js"></script><script src="https://www.goodreads.com/_next/static/chunks/app/review/edit/page-2.js?x=1"></script><script src="https://ailleurs.test/a.js"></script>`;
    expect(chunkPaths(html)).toEqual(["/_next/static/chunks/app/review/edit/page-2.js"]);
    const id = "0123456789abcdef".repeat(3);
    expect(findActionId(`a.createServerReference)("${id}",n,void 0,m,"submitReviewFormAction")`, "submitReviewFormAction")).toBe(id);
    expect(findActionId(`("${id}","autreAction")`, "submitReviewFormAction")).toBeNull();
    expect(findActionId(`createServerReference)("abc",n,"submitReviewFormAction")`, "submitReviewFormAction")).toBeNull(); // trop court
  });

  it("prépare la sauvegarde comme le navigateur", () => {
    const state = parseEditPage(page(row))!;
    const { body, headers } = buildReviewSubmit(state, "42", "a".repeat(40), { text: "Mon avis" });
    const [payload, route] = JSON.parse(body);
    expect(route).toBe("/review/edit/[id]");
    expect(payload).toMatchObject({
      bookId: "kca://book/k1",
      reviewText: "Mon avis",
      privateNotes: "à moi",
      spoilerStatus: true,
      readingSessions: [{ id: "s1" }],
      initialReadingSessions: "$0:0:readingSessions",
    });
    expect(headers["Next-Action"]).toBe("a".repeat(40));
    expect(decodeURIComponent(headers["Next-Router-State-Tree"])).toContain('["id","42","d"]');
  });

  it("ne confirme que si Goodreads renvoie l'avis enregistré, sans erreur", () => {
    expect(submitConfirmed('0:{"a":1}\n1:{"legacyId":"123"}')).toBe(true);
    expect(submitConfirmed('0:{"a":1}')).toBe(false);
    expect(submitConfirmed('0:{"errors":"$Q2"}\n1:{"legacyId":"1"}\n2:[{"message":"non"}]')).toBe(false);
    expect(submitConfirmed('0:{"errors":"$Q2"}\n1:{"legacyId":"1"}\n2:[]')).toBe(true);
  });

  it("compare les avis sans tenir compte des espaces et fins de ligne", () => {
    expect(sameText("a  b\r\nc ", "a b c")).toBe(true);
    expect(sameText("a", "b")).toBe(false);
  });
});

describe("fusion du texte de l'avis", () => {
  const plan = (base: string | undefined, local: string, incoming: string, locked = false) =>
    planReviewText({ base, local, incoming, locked });

  it("première vue: reprend Goodreads si rien ici, garde ici si rien là-bas, signale si les deux diffèrent", () => {
    expect(plan(undefined, "", "texte")).toMatchObject({ apply: true, text: "texte", base: "texte" });
    expect(plan(undefined, "ici", "")).toMatchObject({ apply: false, text: "ici", conflict: null });
    expect(plan(undefined, "ici", "là")).toMatchObject({ apply: false, conflict: { local: "ici", goodreads: "là" } });
    expect(plan(undefined, "pareil", "pareil")).toMatchObject({ apply: false, conflict: null });
  });

  it("un seul côté a changé: on le suit", () => {
    expect(plan("v1", "v1", "v2")).toMatchObject({ apply: true, text: "v2", base: "v2" });
    expect(plan("v1", "v2", "v1")).toMatchObject({ apply: false, text: "v2", base: "v1" });
  });

  it("un avis effacé chez Goodreads l'est aussi ici, sauf lecture douteuse ou texte modifié ici", () => {
    const empty = (local: string, emptyIsReliable: boolean) =>
      planReviewText({ base: "v1", local, incoming: "", locked: false, emptyIsReliable });
    expect(empty("v1", true)).toMatchObject({ apply: true, text: "", base: "", conflict: null });
    expect(empty("v1", false)).toMatchObject({ apply: false, text: "v1" });
    expect(empty("v2", true)).toMatchObject({ apply: false, text: "v2", conflict: { goodreads: "" } });
  });

  it("les deux côtés ont changé, ou un envoi attend: valeur d'ici gardée et conflit noté", () => {
    expect(plan("v1", "v2", "v3")).toMatchObject({ apply: false, text: "v2", conflict: { goodreads: "v3" } });
    expect(plan("v1", "v1", "v3", true)).toMatchObject({ apply: false, conflict: { goodreads: "v3" } });
  });
});
