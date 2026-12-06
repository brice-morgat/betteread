import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  syncOp: { findFirst: vi.fn(), count: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  syncLink: { findUnique: vi.fn() },
  goodreadsSnapshot: { findFirst: vi.fn(), update: vi.fn() },
}));
const getState = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ db }));
vi.mock("./library", () => ({ getState }));

import { dismissConflict, dismissOp, retryOp } from "./syncState";

const op = { id: "op1", userId: "u1", bookId: "b1", kind: "shelve", payload: '{"shelfName":"read"}' };

beforeEach(() => {
  vi.resetAllMocks();
  db.syncOp.findFirst.mockResolvedValue(op);
  db.syncOp.count.mockResolvedValue(0);
  db.syncLink.findUnique.mockResolvedValue({ tokenHash: "h", writeEnabled: true });
  getState.mockResolvedValue({ status: "read" });
});

describe("retryOp", () => {
  it("remet en file un échec de l'utilisateur", async () => {
    expect(await retryOp("u1", "op1")).toBeNull();
    expect(db.syncOp.findFirst).toHaveBeenCalledWith({ where: { id: "op1", userId: "u1", status: "failed" } });
    expect(db.syncOp.update).toHaveBeenCalledWith({ where: { id: "op1" }, data: { status: "pending", error: null } });
  });

  it("ne touche pas à l'opération d'un autre compte", async () => {
    db.syncOp.findFirst.mockResolvedValue(null);
    expect(await retryOp("u2", "op1")).toBe("Opération introuvable.");
    expect(db.syncOp.update).not.toHaveBeenCalled();
  });

  it("refuse si l'envoi vers Goodreads est coupé", async () => {
    db.syncLink.findUnique.mockResolvedValue({ tokenHash: "h", writeEnabled: false });
    expect(await retryOp("u1", "op1")).toContain("Activez");
    expect(db.syncOp.update).not.toHaveBeenCalled();
  });

  it("retire un statut dépassé au lieu de l'envoyer", async () => {
    getState.mockResolvedValue({ status: "reading" });
    expect(await retryOp("u1", "op1")).toContain("a changé");
    expect(db.syncOp.update).not.toHaveBeenCalled();
    expect(db.syncOp.deleteMany).toHaveBeenCalledWith({ where: { id: "op1", userId: "u1" } });
  });
});

describe("abandon", () => {
  it("limite la suppression à l'utilisateur", async () => {
    await dismissOp("u1", "op1");
    expect(db.syncOp.deleteMany.mock.calls[0][0].where).toMatchObject({ id: "op1", userId: "u1" });
  });

  it("n'efface que le champ choisi, sur ses propres conflits", async () => {
    db.goodreadsSnapshot.findFirst.mockResolvedValue({ id: "s1", conflicts: '{"rating":{},"status":{}}' });
    await dismissConflict("u1", "s1", "rating");
    expect(db.goodreadsSnapshot.findFirst).toHaveBeenCalledWith({ where: { id: "s1", userId: "u1" } });
    expect(db.goodreadsSnapshot.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { conflicts: '{"status":{}}' } });
  });

  it("ignore le conflit d'un autre compte", async () => {
    db.goodreadsSnapshot.findFirst.mockResolvedValue(null);
    await dismissConflict("u2", "s1", "rating");
    expect(db.goodreadsSnapshot.update).not.toHaveBeenCalled();
  });
});
