import { describe, expect, it } from "vitest";
import { classifyGoodreadsUrl, redactHtml, redactRecording, redactSecrets } from "./goodreadsPages";

describe("classifyGoodreadsUrl", () => {
  it.each([
    ["https://www.goodreads.com/book/show/234225.Dune", "book"],
    ["https://www.goodreads.com/book/show/234225-dune?from_search=true", "book"],
    ["https://www.goodreads.com/review/list/1234-jean?shelf=read&per_page=100", "shelf"],
    ["https://www.goodreads.com/review/list?shelf=read", "shelf"],
    ["https://www.goodreads.com/review/show/5551234567", "review"],
    ["https://www.goodreads.com/review/edit/34234258?report_event=true", "edit"],
    ["https://www.goodreads.com/", "other"],
    ["https://www.goodreads.com/review/listing", "other"],
    ["pas une adresse", "other"],
  ])("%s -> %s", (url, kind) => expect(classifyGoodreadsUrl(url)).toBe(kind));
});

describe("redactSecrets / redactRecording", () => {
  it("masque les jetons d'un formulaire, d'un JSON et d'une adresse", () => {
    expect(redactSecrets("rating=5&authenticity_token=AbC%2Bd%3D&x=1")).toBe("rating=5&authenticity_token=REDACTED&x=1");
    expect(redactSecrets('{"query":"mutation","jwt":"a.b.c","apiKey":"da2-zz","n":1}')).toBe(
      '{"query":"mutation","jwt":"REDACTED","apiKey":"REDACTED","n":1}',
    );
    expect(redactSecrets("https://www.goodreads.com/review/rate/1?stars_click=true&csrf_token=XYZ")).toBe(
      "https://www.goodreads.com/review/rate/1?stars_click=true&csrf_token=REDACTED",
    );
  });

  it("ne touche pas aux valeurs utiles à comprendre l'appel", () => {
    const s = "shelf=currently-reading&book_id=34234258&rating=4.75";
    expect(redactSecrets(s)).toBe(s);
  });

  it("nettoie tous les champs d'un appel enregistré", () => {
    const [c] = redactRecording([
      {
        method: "post",
        url: "https://www.goodreads.com/shelf/add?token=SECRET",
        body: "authenticity_token=SECRET&name=read",
        status: 200,
        response: '{"accessToken":"SECRET","ok":true}',
      },
    ]);
    expect(JSON.stringify(c)).not.toContain("SECRET");
    expect(c).toMatchObject({ method: "POST", status: 200 });
    expect(c.body).toContain("name=read");
  });
});

describe("redactHtml", () => {
  it("retire les jetons CSRF quel que soit l'ordre des attributs, en gardant la structure", () => {
    const html = [
      '<input type="hidden" name="authenticity_token" value="SECRET1" />',
      '<input value="SECRET2" name="authenticity_token" type="hidden">',
      '<meta name="csrf-token" content="SECRET3">',
      '<meta content="SECRET4" name="csrf-token"/>',
      '<input name="rating" value="5">',
    ].join("\n");
    const out = redactHtml(html);
    expect(out).not.toMatch(/SECRET/);
    expect(out).toContain('name="authenticity_token"');
    expect(out).toContain('<input name="rating" value="5">'); // les autres champs restent intacts
  });

  it("retire le jeton de session et la clé d'API embarqués dans les données de la page", () => {
    const html =
      '<script id="__NEXT_DATA__">{"props":{"pageProps":{"jwtToken":"aaa.bbb.ccc","apiKey":"da2-SECRETKEY","locale":"fr"}}}</script>';
    const out = redactHtml(html);
    expect(out).not.toMatch(/aaa\.bbb|SECRETKEY/);
    expect(out).toContain('"jwtToken":"REDACTED"');
    expect(out).toContain('"locale":"fr"'); // le reste est conservé
  });
});
