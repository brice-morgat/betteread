import { describe, expect, it } from "vitest";
import { classifyStatus, flushQueue, type QueueItem, type QueueStore, type SendResult } from "./offlineQueue";
import { noteInput, reviewInput } from "./schemas";

function memoryStore(initial: QueueItem[] = []): QueueStore & { items: Map<string, QueueItem> } {
  const items = new Map(initial.map((i) => [i.id, i]));
  return {
    items,
    all: async () => [...items.values()],
    put: async (i) => void items.set(i.id, i),
    remove: async (id) => void items.delete(id),
  };
}

const note = (id: string, createdAt: number): QueueItem => ({
  id,
  kind: "note",
  ref: "isbn_9780441013593",
  payload: { content: id },
  createdAt,
});

describe("classifyStatus", () => {
  it.each([
    [201, "ok"],
    [401, "retry"], // session expirée: on garde la note
    [429, "retry"],
    [503, "retry"],
    [400, "drop"],
    [404, "drop"],
  ] as [number, SendResult][])("%i -> %s", (s, r) => expect(classifyStatus(s)).toBe(r));
});

describe("flushQueue", () => {
  it("envoie tout dans l'ordre de création et vide la file", async () => {
    const store = memoryStore([note("b", 2), note("a", 1), note("c", 3)]);
    const sentOrder: string[] = [];
    const r = await flushQueue(store, async (i) => (sentOrder.push(i.id), "ok"));
    expect(sentOrder).toEqual(["a", "b", "c"]);
    expect(r).toEqual({ sent: 3, dropped: 0, remaining: 0 });
    expect(store.items.size).toBe(0);
  });

  it("s'arrête au premier échec réseau et garde le reste, sans rien perdre", async () => {
    const store = memoryStore([note("a", 1), note("b", 2), note("c", 3)]);
    const r = await flushQueue(store, async (i) => (i.id === "b" ? "retry" : "ok"));
    expect(r).toEqual({ sent: 1, dropped: 0, remaining: 2 });
    expect([...store.items.keys()].sort()).toEqual(["b", "c"]);
  });

  it("traite une exception d'envoi comme un réseau absent", async () => {
    const store = memoryStore([note("a", 1)]);
    const r = await flushQueue(store, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(r.remaining).toBe(1);
    expect(store.items.size).toBe(1);
  });

  it("abandonne un élément refusé définitivement sans bloquer les suivants", async () => {
    const store = memoryStore([note("bad", 1), note("good", 2)]);
    const r = await flushQueue(store, async (i) => (i.id === "bad" ? "drop" : "ok"));
    expect(r).toEqual({ sent: 1, dropped: 1, remaining: 0 });
  });

  it("rejouer deux fois ne renvoie rien de plus", async () => {
    const store = memoryStore([note("a", 1)]);
    let calls = 0;
    const send = async () => (calls++, "ok" as const);
    await flushQueue(store, send);
    await flushQueue(store, send);
    expect(calls).toBe(1);
  });
});

describe("validation partagée", () => {
  it("refuse une note vide ou faite d'espaces", () => {
    expect(noteInput.safeParse({ ref: "isbn_9780441013593", content: "   " }).success).toBe(false);
  });

  it("accepte une note sans page, avec valeurs par défaut", () => {
    const r = noteInput.parse({ ref: "isbn_9780441013593", content: " Beau passage " });
    expect(r.content).toBe("Beau passage");
    expect(r.isQuote).toBe(false);
  });

  it("refuse une note à 6 étoiles ou hors du pas de 0,25", () => {
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: 6, content: "x" }).success).toBe(false);
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: 3.3, content: "x" }).success).toBe(false);
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: 0, content: "x" }).success).toBe(false);
  });

  it("accepte les quarts d'étoile de Goodreads (4,75)", () => {
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: 4.75, content: "x" }).success).toBe(true);
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: 3.5, content: "x" }).success).toBe(true);
  });

  it("accepte un avis sans note chiffrée", () => {
    expect(reviewInput.safeParse({ ref: "ol_OL1W", rating: null, content: "Super" }).success).toBe(true);
  });
});
