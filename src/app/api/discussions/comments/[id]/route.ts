import { z } from "zod";
import { deleteComment, editComment, MAX_COMMENT } from "@/lib/social/discussions";
import { body, run } from "../../run";

type Ctx = { params: Promise<{ id: string }> };
const patch = z.object({ content: z.string().max(MAX_COMMENT), spoilerAll: z.boolean().default(false) });

/** Modifier sa propre réponse (404 pour toute autre). */
export const PATCH = (req: Request, { params }: Ctx) =>
  run(req, async (userId) => {
    const { id } = await params;
    await editComment(userId, id, await body(req, patch));
    return { ok: true };
  });

/** Supprimer sa propre réponse: réelle sans réponses, sinon « Message supprimé ». */
export const DELETE = (req: Request, { params }: Ctx) =>
  run(req, async (userId) => {
    const { id } = await params;
    return { ok: true, result: await deleteComment(userId, id) };
  });
