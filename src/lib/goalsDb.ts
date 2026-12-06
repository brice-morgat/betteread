/** Objectifs de lecture: accès base. Chaque requête filtre sur l'utilisateur de la session. */
import { db, type DbClient } from "./db";
import { GOAL_MIN_YEAR, computeGoalProgress, countReadInYear, currentYear, type GoalProgress } from "./goals";
import { goalInput, type GoalInput } from "./schemas";

export async function getGoal(
  userId: string,
  year: number,
  client: DbClient = db,
): Promise<{ year: number; target: number } | null> {
  const goal = await client.readingGoal.findUnique({ where: { userId_year: { userId, year } } });
  return goal ? { year: goal.year, target: goal.target } : null;
}

export async function setGoal(userId: string, input: GoalInput, client: DbClient = db): Promise<void> {
  const { year, target } = goalInput.parse(input);
  // La borne haute dépend de l'horloge: elle ne peut pas être dans le schéma partagé.
  if (year < GOAL_MIN_YEAR || year > currentYear() + 1) throw new Error("Année hors limites.");
  await client.readingGoal.upsert({
    where: { userId_year: { userId, year } },
    create: { userId, year, target },
    update: { target },
  });
}

/** Idempotent: supprimer un objectif absent n'est pas une erreur. */
export async function deleteGoal(userId: string, year: number, client: DbClient = db): Promise<void> {
  await client.readingGoal.deleteMany({ where: { userId, year } });
}

export async function readCountsForYear(
  userId: string,
  year: number,
  client: DbClient = db,
): Promise<{ counted: number; undated: number }> {
  // L'étagère « lu » fait foi pour le statut; l'année se filtre en JS car elle dépend du fuseau.
  const rows = await client.readingProgress.findMany({
    where: { userId, book: { shelfItems: { some: { shelf: { userId, kind: "read" } } } } },
    select: { finishedAt: true },
  });
  return countReadInYear(rows, year);
}

export async function getGoalProgress(
  userId: string,
  year: number,
  now: Date = new Date(),
  client: DbClient = db,
): Promise<GoalProgress | null> {
  const goal = await getGoal(userId, year, client);
  if (!goal) return null;
  return computeGoalProgress(goal, await readCountsForYear(userId, year, client), now);
}
