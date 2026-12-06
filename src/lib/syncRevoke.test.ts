import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ syncLink: { updateMany: vi.fn() }, syncOp: { deleteMany: vi.fn() } }));
vi.mock("./db", () => ({ db }));

import { revokeSyncToken } from "./syncToken";

describe("revokeSyncToken", () => {
  it("désactive l'écriture et vide la file d'envoi", async () => {
    await revokeSyncToken("u1");
    expect(db.syncLink.updateMany.mock.calls[0][0].data).toMatchObject({ tokenHash: null, writeEnabled: false });
    expect(db.syncOp.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1", status: "pending" } });
  });
});
