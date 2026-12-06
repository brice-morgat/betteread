import { revalidatePath } from "next/cache";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import {
  addToList,
  createList,
  customLists,
  deleteList,
  ensureBook,
  getState,
  removeFromList,
  setStatus,
  updateList,
} from "@/lib/library";
import { serverSync } from "@/lib/goodreadsServerSync";
import { hasSession } from "@/lib/goodreadsSession";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { applyProgress } from "@/lib/progressSync";
import { onStatusChanged } from "@/lib/social/activity";
import { enqueueShelve, syncPageFor } from "@/lib/syncOps";

const ref = z.string().min(3).max(120);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), ref, status: z.enum(["to-read", "reading", "read"]).nullable() }),
  z.object({
    action: z.literal("progress"),
    ref,
    currentPage: z.number().int().min(0).max(100000).optional(),
    percent: z.number().min(0).max(100).optional(),
  }),
  z.object({ action: z.literal("list-add"), ref, shelfId: z.string().min(1) }),
  z.object({ action: z.literal("list-remove"), ref, shelfId: z.string().min(1) }),
  z.object({
    action: z.literal("list-create"),
    name: z.string().trim().min(1).max(60),
    description: z.string().max(500).optional(),
    ref: ref.optional(),
  }),
  z.object({ action: z.literal("list-delete"), shelfId: z.string().min(1) }),
  z.object({
    action: z.literal("list-update"),
    shelfId: z.string().min(1),
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().max(500).nullable().optional(),
    sort: z.enum(["added", "title", "author"]).optional(),
  }),
]);

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const userId = session.user.id;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const a = parsed.data;

  try {
    let bookId: string | undefined;
    let sync: { queued: boolean; url: string } | null = null;
    if ("ref" in a && a.ref) {
      const book = await ensureBook(a.ref);
      if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
      bookId = book.id;
    }

    const server = await hasSession(userId);
    let pushByServer = false;
    // Mis en file seulement si l'écriture vers Goodreads est activée (jamais depuis un import).
    const queueShelve = async (status: Parameters<typeof enqueueShelve>[2]) => {
      if (!(await enqueueShelve(userId, bookId!, status))) return;
      if (server) pushByServer = true;
      else sync = { queued: true, url: await syncPageFor(bookId!) };
    };

    switch (a.action) {
      case "status":
        await setStatus(userId, bookId!, a.status);
        await queueShelve(a.status);
        // Fil d'activité: action de l'utilisateur seulement (la synchro et l'import n'appellent jamais ce point).
        await onStatusChanged(userId, bookId!, a.status).catch((e) => console.error("activité", e));
        break;
      case "progress": {
        const before = (await getState(userId, bookId!)).status;
        const pushed = await applyProgress(userId, bookId!, { currentPage: a.currentPage, percent: a.percent });
        if (before !== "reading" && before !== "read")
          await onStatusChanged(userId, bookId!, "reading").catch((e) => console.error("activité", e));
        if (pushed.pushByServer) pushByServer = true;
        if (pushed.sync) sync = pushed.sync;
        break;
      }
      case "list-add":
        await addToList(userId, a.shelfId, bookId!);
        break;
      case "list-remove":
        await removeFromList(userId, a.shelfId, bookId!);
        break;
      case "list-create": {
        const list = await createList(userId, a.name, undefined, { description: a.description });
        if (bookId) await addToList(userId, list.id, bookId);
        break;
      }
      case "list-delete":
        await deleteList(userId, a.shelfId);
        break;
      case "list-update":
        await updateList(userId, a.shelfId, { name: a.name, description: a.description, sort: a.sort });
        break;
    }
    if (a.action.startsWith("list-")) {
      revalidatePath("/lists");
      if ("shelfId" in a) revalidatePath(`/lists/${a.shelfId}`);
    }

    // Après la réponse: l'écran n'attend pas Goodreads.
    if (pushByServer) after(() => serverSync(userId, "push"));

    return NextResponse.json({
      sync, // non nul quand un changement attend d'être envoyé vers Goodreads
      library: bookId ? await getState(userId, bookId) : null,
      lists: await customLists(userId),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erreur";
    return NextResponse.json({ error: msg }, { status: e instanceof ProviderUnavailableError ? 503 : 400 });
  }
}
