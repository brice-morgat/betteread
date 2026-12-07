"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { parseGoodreadsUserId } from "@/lib/goodreadsAccount";
import { CONFLICT_KEYS, type ConflictKey } from "@/lib/goodreadsMerge";
import { serverSync } from "@/lib/goodreadsServerSync";
import { forgetSession, hasSession } from "@/lib/goodreadsSession";
import { currentYear } from "@/lib/goals";
import { deleteGoal, setGoal } from "@/lib/goalsDb";
import { goalInput } from "@/lib/schemas";
import { checkGoalReached } from "@/lib/social/activity";
import { dismissConflict, dismissOp, retryOp, saveGoodreadsAccount } from "@/lib/syncState";
import { removeSubscription, saveSubscription } from "@/lib/push";

export async function setLang(lang: "fr" | "all") {
  (await cookies()).set("br_lang", lang, { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax" });
  revalidatePath("/", "layout");
}

/** Active ou coupe l'écriture vers Goodreads. Désactivée par défaut; la couper vide aussi la file en attente. */
export async function setGoodreadsWrite(enabled: boolean) {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non connecté");
  const userId = session.user.id;
  await db.syncLink.updateMany({
    where: { userId, provider: "goodreads", tokenHash: { not: null } },
    data: { writeEnabled: enabled },
  });
  if (!enabled) await db.syncOp.deleteMany({ where: { userId, status: "pending" } });
  // Réactivée avec une session: ce qui attendait part tout de suite.
  else if (await hasSession(userId)) after(() => serverSync(userId, "push"));
  revalidatePath("/settings");
}

/** Confirme le compte Goodreads dont les étagères sont importées. Une saisie vide retire la confirmation. */
export async function setGoodreadsAccount(input: string): Promise<{ error?: string }> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non connecté");
  const id = input.trim() ? parseGoodreadsUserId(input) : null;
  if (input.trim() && !id) return { error: "Collez l'adresse de votre profil Goodreads (goodreads.com/user/show/…)." };
  await saveGoodreadsAccount(session.user.id, id);
  revalidatePath("/settings");
  return {};
}

// Les arguments d'une action viennent du navigateur: session vérifiée, types vérifiés, accès limité à ses données.
async function sessionUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non connecté");
  return session.user.id;
}

/** Efface la session Goodreads gardée par le serveur. */
export async function disconnectGoodreadsSession(): Promise<void> {
  await forgetSession(await sessionUserId());
  revalidatePath("/settings");
}

export async function retrySyncOp(opId: string): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  if (typeof opId !== "string") return { error: "Requête invalide" };
  const error = await retryOp(userId, opId);
  revalidatePath("/settings");
  return error ? { error } : {};
}

export async function dismissSyncOp(opId: string): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  if (typeof opId !== "string") return { error: "Requête invalide" };
  await dismissOp(userId, opId);
  revalidatePath("/settings");
  return {};
}

export async function dismissSyncConflict(snapshotId: string, field: ConflictKey): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  if (typeof snapshotId !== "string" || !CONFLICT_KEYS.includes(field)) return { error: "Requête invalide" };
  await dismissConflict(userId, snapshotId, field);
  revalidatePath("/settings");
  return {};
}

const GOAL_ERROR = "Entrez un nombre de livres entre 1 et 1000.";

/** Fixe ou modifie l'objectif d'une année (un seul par année). */
export async function saveReadingGoal(input: unknown): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  const parsed = goalInput.safeParse(input);
  if (!parsed.success) {
    // Seuls les messages français du schéma sont renvoyés tels quels; les erreurs de type de zod sont en anglais.
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === "year") return { error: "Année invalide." };
    const french = issue?.path[0] === "target" && /^(Entrez|L'objectif|1000)/.test(issue.message);
    return { error: french ? issue.message : GOAL_ERROR };
  }
  if (parsed.data.year > currentYear() + 1) return { error: "Cette année est trop lointaine." };
  await setGoal(userId, parsed.data);
  // Cible déjà atteinte (ex. objectif abaissé): événement « objectif atteint », une fois par année.
  await checkGoalReached(userId).catch((e) => console.error("activité", e));
  revalidatePath("/lists");
  revalidatePath("/");
  return {};
}

export async function removeReadingGoal(year: unknown): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  if (typeof year !== "number" || !Number.isInteger(year)) return { error: "Requête invalide" };
  await deleteGoal(userId, year);
  revalidatePath("/lists");
  revalidatePath("/");
  return {};
}

type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

function isPushSubscriptionInput(v: unknown): v is PushSubscriptionInput {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const keys = o.keys as Record<string, unknown> | undefined;
  return typeof o.endpoint === "string" && typeof keys?.p256dh === "string" && typeof keys?.auth === "string";
}

/** Abonne cet appareil aux notifications push (reçu du navigateur après `pushManager.subscribe`). */
export async function subscribePush(sub: unknown): Promise<{ error?: string }> {
  const userId = await sessionUserId();
  if (!isPushSubscriptionInput(sub)) return { error: "Abonnement invalide" };
  await saveSubscription(userId, sub);
  return {};
}

export async function unsubscribePush(endpoint: unknown): Promise<{ error?: string }> {
  await sessionUserId();
  if (typeof endpoint !== "string") return { error: "Requête invalide" };
  await removeSubscription(endpoint);
  return {};
}
