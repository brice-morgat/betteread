/** Routes de jeu: schémas d'entrée et garde d'authentification communs. */
import { z } from "zod";
import { auth } from "@/auth";
import { isOtherUser } from "../requestUser";
import { METRICS } from "./challenges";
import { CRITERIA } from "./leaderboard";
import { GameError } from "./gameDb";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const challengeBody = z.union([
  z.object({ suggestion: z.string().min(1).max(40) }).strict(),
  z.object({
    title: z.string().max(80).optional(),
    metric: z.enum(METRICS),
    target: z.number().int().min(1).max(100000),
    dailyMin: z.number().int().min(5).max(600).nullish(),
    periodKind: z.enum(["day", "week", "month", "year", "custom"]),
    startDay: day,
    endDay: day,
    scope: z.enum(["personal", "friends"]).optional(),
    memberIds: z.array(z.string().min(1).max(64)).max(9).optional(),
  }).strict(),
]);

export const challengePatch = z.object({ action: z.enum(["archive", "retry"]) }).strict();
export const respondBody = z.object({ action: z.enum(["accept", "decline", "leave"]) }).strict();
export const settingsBody = z.object({
  enabled: z.boolean().optional(),
  rankOptIn: z.boolean().optional(),
  dailyGoalMin: z.number().int().min(5).max(600).nullable().optional(),
}).strict();
export const boardQuery = z.object({
  criterion: z.enum(CRITERIA).default("time"),
  kind: z.enum(["week", "month", "year", "all"]).default("week"),
  anchor: day.optional(),
});

/** Utilisateur de la session, ou null (401). */
export async function requestUser(req: Request): Promise<string | null> {
  const id = (await auth())?.user?.id;
  return id && !isOtherUser(req, id) ? id : null;
}

export const unauthorized = () => Response.json({ error: "Non connecté" }, { status: 401 });
export const badRequest = (error = "Requête invalide.") => Response.json({ error }, { status: 400 });

/** Convertit les erreurs métier en réponse lisible; relance le reste. */
export function gameError(error: unknown) {
  if (error instanceof GameError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
  throw error;
}
