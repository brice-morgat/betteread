"use server";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { rangeFor, type ChallengePeriod } from "@/lib/game/challenges";
import {
  archiveChallenge as archive, createChallenge, createSuggested, deleteChallenge, GameError, respondChallenge,
  retryChallenge, setGameSettings,
} from "@/lib/game/gameDb";
import { localDayKey } from "@/lib/game/periods";

async function owner() {
  const account = await auth();
  if (!account?.user?.id) throw new Error("Compte déconnecté.");
  return account.user.id;
}
function refresh() {
  for (const path of ["/stats", "/ranking", "/settings"]) revalidatePath(path);
}
/** Exécute une action de défi; une erreur métier revient en message lisible dans la page. */
async function challengeAction(run: (userId: string) => Promise<unknown>) {
  const userId = await owner();
  let message = "";
  try { await run(userId); } catch (error) {
    if (!(error instanceof GameError)) throw error;
    message = error.message;
  }
  refresh();
  if (message) redirect(`/stats?defi=${encodeURIComponent(message)}#defis`);
}
const field = (form: FormData, name: string) => String(form.get(name) ?? "");

export async function toggleGame(form: FormData) {
  const userId = await owner();
  await setGameSettings(userId, { enabled: form.get("enable") === "yes" });
  refresh();
}
export async function toggleRank(form: FormData) {
  const userId = await owner();
  try { await setGameSettings(userId, { rankOptIn: form.get("enable") === "yes" }); } catch (error) {
    if (!(error instanceof GameError)) throw error;
  }
  refresh();
}
export async function launchSuggestion(form: FormData) {
  await challengeAction((userId) => createSuggested(userId, field(form, "key")));
}
export async function addChallenge(form: FormData) {
  await challengeAction((userId) => {
    const periodKind = field(form, "period") as ChallengePeriod;
    const today = localDayKey(new Date());
    const range = periodKind === "custom"
      ? { startDay: field(form, "startDay") || today, endDay: field(form, "endDay") }
      : rangeFor(periodKind, today);
    const metric = field(form, "metric");
    const memberIds = form.getAll("friend").map(String).slice(0, 9);
    return createChallenge(userId, {
      title: field(form, "title").trim() || undefined, metric, target: Number(field(form, "target")),
      dailyMin: metric === "dayswithmin" ? Number(field(form, "dailyMin")) : null, periodKind, ...range,
      scope: memberIds.length ? "friends" : "personal", memberIds,
    });
  });
}
export async function archiveChallenge(form: FormData) {
  await challengeAction((userId) => archive(userId, field(form, "id")));
}
export async function removeChallenge(form: FormData) {
  await challengeAction((userId) => deleteChallenge(userId, field(form, "id")));
}
export async function retryChallengeAction(form: FormData) {
  await challengeAction((userId) => retryChallenge(userId, field(form, "id")));
}
export async function respondChallengeAction(form: FormData) {
  const action = field(form, "action");
  if (action !== "accept" && action !== "decline" && action !== "leave") return;
  await challengeAction((userId) => respondChallenge(userId, field(form, "id"), action));
}
