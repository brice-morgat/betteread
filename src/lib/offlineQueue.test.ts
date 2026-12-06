import { describe, expect, it } from "vitest";
import { classifyStatus, flushQueue, forUser, withBookLock, type QueueItem, type QueueStore, type SendResult } from "./offlineQueue";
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

const note = (id: string, createdAt: number, ref = "isbn_9780441013593"): QueueItem => ({
  id,
  kind: "note",
  ref,
  payload: { content: id },
  createdAt,
});

describe("classifyStatus", () => {
  it.each([
    [201, "ok"],
    [401, "retry"], // session expirée: on garde la note
    [429, "retry"],
    [503, "retry"],
    [400, "refused"],
    [404, "refused"],
  ] as [number, SendResult][])("%i -> %s", (s, r) => expect(classifyStatus(s)).toBe(r));
});

describe("flushQueue", () => {
  it("envoie tout dans l'ordre de création et vide la file", async () => {
    const store = memoryStore([note("b", 2), note("a", 1), note("c", 3)]);
    const sentOrder: string[] = [];
    const r = await flushQueue(store, async (i) => (sentOrder.push(i.id), "ok"));
    expect(sentOrder).toEqual(["a", "b", "c"]);
    expect(r).toEqual({ sent: 3, refused: 0, remaining: 0 });
    expect(store.items.size).toBe(0);
  });

  it("un échec retient la suite du même livre, jamais les autres livres", async () => {
    const store = memoryStore([note("a1", 1, "gb_a"), note("a2", 2, "gb_a"), note("b", 3, "gb_b")]);
    const tried: string[] = [];
    const r = await flushQueue(store, async (i) => (tried.push(i.id), i.id === "a1" ? "retry" : "ok"));
    expect(tried).toEqual(["a1", "b"]);
    expect(r).toEqual({ sent: 1, refused: 0, remaining: 2 });
    expect(store.items.get("a1")?.failure).toBe("retry");

    // Le fournisseur revient: les écritures retenues partent dans l'ordre.
    tried.length = 0;
    await flushQueue(store, async (i) => (tried.push(i.id), "ok"));
    expect(tried).toEqual(["a1", "a2"]);
    expect(store.items.size).toBe(0);
  });

  it("traite une exception d'envoi comme un réseau absent", async () => {
    const store = memoryStore([note("a", 1)]);
    const r = await flushQueue(store, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(r.remaining).toBe(1);
    expect(store.items.size).toBe(1);
  });

  it("garde un élément refusé, sans bloquer les suivants, même sur le même livre", async () => {
    const store = memoryStore([note("bad", 1), note("good", 2)]);
    const r = await flushQueue(store, async (i) => (i.id === "bad" ? "refused" : "ok"));
    expect(r).toEqual({ sent: 1, refused: 1, remaining: 1 });
    expect(store.items.get("bad")).toMatchObject({ failure: "refused", payload: { content: "bad" } });
  });

  it.each(["ok", "retry", "refused"] as SendResult[])(
    "un avis réécrit pendant l'envoi de l'ancien n'est ni effacé ni écrasé (%s)",
    async (result) => {
      const review = (content: string, createdAt: number): QueueItem => ({
        id: "review:u:gb_a",
        kind: "review",
        ref: "gb_a",
        payload: { content },
        createdAt,
      });
      const store = memoryStore([review("ancien", 1)]);
      await flushQueue(store, async () => {
        await store.put(review("nouveau", 2));
        return result;
      });
      expect(store.items.get("review:u:gb_a")).toEqual(review("nouveau", 2));
    },
  );

  it("n'envoie pas un avis retiré pendant qu'il attendait son tour", async () => {
    const store = memoryStore([note("a", 1, "gb_a"), note("b", 2, "gb_b")]);
    const tried: string[] = [];
    await flushQueue(store, async (i) => {
      tried.push(i.id);
      await store.remove("b");
      return "ok";
    });
    expect(tried).toEqual(["a"]);
  });

  it("une écriture directe sur un livre attend la fin de l'envoi en cours pour ce livre", async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const flush = flushQueue(memoryStore([note("ancien", 1, "gb_a")]), async () => {
      await gate;
      order.push("ancien");
      return "ok";
    });
    await new Promise((r) => setTimeout(r, 0));
    const direct = withBookLock("gb_a", async () => void order.push("nouveau"));
    release();
    await Promise.all([flush, direct]);
    expect(order).toEqual(["ancien", "nouveau"]);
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

describe("forUser", () => {
  it("n'envoie et ne montre que les écritures du compte connecté, sans effacer les autres", async () => {
    const base = memoryStore([{ ...note("autre", 1), userId: "u1" }]);
    const mine = forUser(base, "u2");
    await mine.put(note("a-moi", 2));
    expect((await mine.all()).map((i) => i.id)).toEqual(["a-moi"]);
    await flushQueue(mine, async () => "ok");
    expect([...base.items.keys()]).toEqual(["autre"]);
  });
});

describe("flushQueue: chapitres lus", () => {
  const chapter = (n: number, read: boolean, createdAt: number, ref = "gb_a"): QueueItem => ({
    id: `chapter:u:${ref}:${n}`,
    kind: "chapter",
    ref,
    payload: { ref, chapter: n, read },
    createdAt,
  });

  it("est envoyé via send puis retiré sur ok", async () => {
    const store = memoryStore([chapter(3, true, 1)]);
    const sent: QueueItem[] = [];
    const r = await flushQueue(store, async (i) => (sent.push(i), "ok"));
    expect(sent.map((i) => i.kind)).toEqual(["chapter"]);
    expect(r).toEqual({ sent: 1, refused: 0, remaining: 0 });
  });

  it("est gardé avec failure «retry» sur un échec temporaire (5xx)", async () => {
    const store = memoryStore([chapter(3, true, 1)]);
    const r = await flushQueue(store, async () => classifyStatus(503));
    expect(r.remaining).toBe(1);
    expect(store.items.get("chapter:u:gb_a:3")?.failure).toBe("retry");
  });

  it("deux marquages du même chapitre ne laissent qu'un élément: le dernier état gagne", async () => {
    const store = memoryStore();
    await store.put(chapter(3, true, 1));
    await store.put(chapter(3, false, 2)); // même id: remplace
    expect(store.items.size).toBe(1);
    const sent: unknown[] = [];
    await flushQueue(store, async (i) => (sent.push(i.payload.read), "ok"));
    expect(sent).toEqual([false]);
  });

  it("mélangé à des notes du même livre: chacun part une fois, ordre de création", async () => {
    const store = memoryStore([note("n1", 1, "gb_a"), chapter(2, true, 2), note("n2", 3, "gb_a")]);
    const order: string[] = [];
    await flushQueue(store, async (i) => (order.push(i.kind), "ok"));
    expect(order).toEqual(["note", "chapter", "note"]);
    expect(store.items.size).toBe(0);
  });
});
