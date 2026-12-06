import { describe, expect, it } from "vitest";
import { TROPES } from "../data/tropes";
import {
  detectTropes,
  looseKey,
  matchTrope,
  norm,
  searchTropes,
  seedTropes,
  subjectToFrench,
  subjectToTrope,
  tropeHref,
  tropeLabel,
  withoutTropeGenres,
} from "./tropes";

const slugs = (description: string, extra: Parameters<typeof detectTropes>[0] = {}) =>
  detectTropes({ description, ...extra }).map((m) => m.slug);

describe("norm / looseKey", () => {
  it("retire accents, casse, ligatures et unifie les apostrophes", () => {
    expect(norm("  Âmes SŒURS  d’Été ")).toBe("ames soeurs d'ete");
    expect(norm("Slow–burn")).toBe("slow-burn");
  });
  it("looseKey ignore tirets, barres et parenthèses", () => {
    expect(looseKey("Romance lente (slow burn)")).toBe("romance lente");
    expect(looseKey("Anti-héros")).toBe("anti heros");
  });
});

describe("detectTropes: positifs", () => {
  it("reconnaît formes anglaises, françaises, accents et tirets", () => {
    expect(slugs("A tale of enemies-to-lovers and a Slow-burn romance.")).toEqual(
      expect.arrayContaining(["enemies-to-lovers", "slow-burn"]),
    );
    expect(slugs("Une histoire d'ennemis à amants, de la haine à l'amour.")).toContain("enemies-to-lovers");
    expect(slugs("Un MARIAGE DE CONVENANCE qui tourne mal")).toContain("marriage-of-convenience");
    expect(slugs("Deux ennemis devenus amants")).toContain("enemies-to-lovers");
    expect(slugs("Des âmes sœurs, un lien de fated mates")).toContain("fated-mates");
    expect(slugs("Un narrateur peu fiable et une double temporalité")).toEqual(
      expect.arrayContaining(["unreliable-narrator", "dual-timeline"]),
    );
  });

  it("gère les pluriels", () => {
    expect(slugs("Des braquages en série")).toContain("heist");
    expect(slugs("Deux fated mate")).toContain("fated-mates");
    expect(slugs("Des boucles temporelles")).toContain("time-loop");
  });

  it("cherche aussi dans le titre", () => {
    expect(detectTropes({ title: "My Fake Boyfriend Deal", description: "" }).map((m) => m.slug)).toContain("fake-dating");
  });

  it("exemple de la spec: fake dating + grumpy sunshine (Funny Story)", () => {
    const d = "Her fake boyfriend is her ex's fiancée's ex. A grumpy / sunshine rom-com.";
    expect(slugs(d)).toEqual(expect.arrayContaining(["fake-dating", "grumpy-sunshine"]));
  });

  it("source `text` pour un motif du texte", () => {
    expect(detectTropes({ description: "an enemies to lovers story" })).toEqual([
      { slug: "enemies-to-lovers", source: "text" },
    ]);
  });
});

describe("detectTropes: faux positifs évités", () => {
  it("ne déclenche pas sur des mots isolés ou proches", () => {
    expect(slugs("They are enemies. The enemy lines held. Burn after reading.")).toEqual([]);
    expect(slugs("A story about lovers and a slow river, a burning house")).toEqual([]);
    expect(slugs("Fourth Wing: Violet must survive the war college and dragons.")).toEqual([]);
    expect(slugs("")).toEqual([]);
    expect(detectTropes({})).toEqual([]);
  });

  it("ignore une négation simple", () => {
    expect(slugs("This is not a slow burn.")).not.toContain("slow-burn");
    expect(slugs("Pas de triangle amoureux ici")).not.toContain("love-triangle");
    expect(slugs("No love triangle, no fake dating.")).toEqual([]);
    expect(slugs("Sans mariage de convenance")).toEqual([]);
  });

  it("garde un motif non nié quand un autre l'est", () => {
    expect(slugs("Not a slow burn but a real enemies to lovers romance")).toEqual(["enemies-to-lovers"]);
  });

  it("les motifs faibles seuls ne comptent pas", () => {
    expect(slugs("Un joueur de hockey rentre dans son village")).toEqual([]);
    expect(slugs("The Redemption of a village mafia boss")).toEqual([]);
    expect(slugs("An academy for young pilots")).toEqual([]);
    expect(slugs("Un homme protecteur")).toEqual([]);
  });

  it("un motif faible compte avec un second indice (genre romance ou 2 occurrences)", () => {
    expect(slugs("A hockey player and his rival", { genres: ["Romance"] })).toContain("sports-romance");
    expect(slugs("Revenge, always revenge.")).toContain("revenge");
    expect(slugs("Une vengeance, puis une autre vengeance")).toContain("revenge");
  });
});

describe("detectTropes: sujets, graines, limites", () => {
  it("source `subject` quand un sujet Open Library égale le trope (accents/casse/tirets ignorés)", () => {
    expect(detectTropes({ genres: ["Fantasy", "Enemies to Lovers"] })).toEqual([
      { slug: "enemies-to-lovers", source: "subject" },
    ]);
    expect(detectTropes({ subjects: ["slow-burn"] })).toEqual([{ slug: "slow-burn", source: "subject" }]);
  });

  it("source `seed` pour un livre connu, même avec un sous-titre ou un tome", () => {
    expect(detectTropes({ title: "Fourth Wing", authors: ["Rebecca Yarros"] })).toEqual([
      { slug: "romantasy", source: "seed" },
    ]);
    expect(seedTropes("Fourth Wing - Version française", ["Rebecca Yarros"])).toEqual(["romantasy"]);
    expect(seedTropes("A Court of Thorns and Roses (Tome 1)", ["Sarah J. Maas"])).toEqual(["romantasy"]);
    expect(seedTropes("Fourth Wing", ["Quelqu'un d'autre"])).toEqual([]);
    expect(seedTropes("Fourth Wing", undefined)).toEqual([]);
  });

  it("la source la plus forte l'emporte, sans doublon", () => {
    const r = detectTropes({
      title: "Fourth Wing",
      authors: ["Rebecca Yarros"],
      description: "romantasy at its best",
      genres: ["Romantasy"],
    });
    expect(r).toEqual([{ slug: "romantasy", source: "seed" }]);
  });

  it("limite à 6 résultats", () => {
    const all = TROPES.map((t) => t.fr).join(". ");
    expect(detectTropes({ description: all, genres: TROPES.map((t) => t.en) }).length).toBeLessThanOrEqual(6);
    expect(detectTropes({ genres: TROPES.map((t) => t.en) })).toHaveLength(6);
  });

  it("détecte un résumé autoédité avec deux tropes (spec)", () => {
    const d = "Rivals turned lovers: enemies to lovers and a delicious slow burn, perfect for fans of small town romance.";
    expect(slugs(d)).toEqual(expect.arrayContaining(["enemies-to-lovers", "slow-burn", "small-town"]));
  });
});

describe("matchTrope", () => {
  it("reconnaît libellés FR, EN, slug et alias", () => {
    expect(matchTrope("Enemies to Lovers")?.slug).toBe("enemies-to-lovers");
    expect(matchTrope("ennemis à amants")?.slug).toBe("enemies-to-lovers");
    expect(matchTrope("enemies-to-lovers")?.slug).toBe("enemies-to-lovers");
    expect(matchTrope("slow burn")?.slug).toBe("slow-burn");
    expect(matchTrope("ÉCART D’ÂGE")?.slug).toBe("age-gap");
    expect(matchTrope("Grumpy x sunshine")?.slug).toBe("grumpy-sunshine");
  });
  it("renvoie rien pour une saisie trop générique ou inconnue", () => {
    expect(matchTrope("romance")).toBeUndefined();
    expect(matchTrope("fantasy")).toBeUndefined();
    expect(matchTrope("")).toBeUndefined();
  });
});

describe("sujets Open Library en français", () => {
  it("convertit un sujet de trope, laisse les autres", () => {
    expect(subjectToFrench("enemies to lovers")).toBe("Ennemis devenus amants");
    expect(subjectToFrench("Found family")).toBe("Famille choisie");
    expect(subjectToFrench("Science fiction")).toBe("Science fiction");
    expect(subjectToTrope("fake dating")?.slug).toBe("fake-dating");
  });
  it("retire les tropes de la liste des genres", () => {
    expect(withoutTropeGenres(["Fantasy", "Slow burn", "Romance"])).toEqual(["Fantasy", "Romance"]);
    expect(withoutTropeGenres(["Slow burn"])).toBeUndefined();
    expect(withoutTropeGenres(undefined)).toBeUndefined();
  });
});

describe("libellés et recherche", () => {
  it("libellé selon la langue et lien de recherche", () => {
    expect(tropeLabel("slow-burn", "fr")).toBe("Romance lente (slow burn)");
    expect(tropeLabel("slow-burn", "all")).toBe("Slow burn");
    expect(tropeLabel("inconnu")).toBe("inconnu");
    expect(tropeHref("heist", "fr")).toBe("/?q=Casse%20%2F%20braquage");
  });
  it("searchTropes filtre sans accents ni casse", () => {
    expect(searchTropes("")).toHaveLength(40);
    expect(searchTropes("HUIS").map((t) => t.slug)).toEqual(["locked-room"]);
    expect(searchTropes("ecart").map((t) => t.slug)).toContain("age-gap");
    expect(searchTropes("zzzz")).toEqual([]);
  });
});
