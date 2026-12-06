"use server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { dayKey, periodBounds } from "@/lib/readingTime";
import { revalidatePath } from "next/cache";

async function owner() {
  const account = await auth();
  if (!account?.user?.id) throw new Error("Compte déconnecté.");
  return account.user.id;
}
export async function toggleGame(form: FormData) {
  const userId = await owner(), enabled = form.get("enable") === "yes";
  const data = enabled ? { enabled } : { enabled, rankOptIn: false };
  await db.gameProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  revalidatePath("/stats"); revalidatePath("/ranking");
}
export async function toggleRank(form: FormData) {
  const userId = await owner(), rankOptIn = form.get("enable") === "yes";
  await db.$transaction(async tx => {
    const current = await tx.gameProfile.findUnique({ where: { userId } });
    if (rankOptIn && current?.enabled === false) return;
    await tx.gameProfile.upsert({ where: { userId }, create: { userId, rankOptIn }, update: { rankOptIn } });
  });
  revalidatePath("/ranking");
}
export async function addChallenge(form: FormData) {
  const ownerId = await owner();
  const target = Number(form.get("target")), periodKind = String(form.get("period"));
  if (!Number.isInteger(target) || target < 1 || target > 10080 || (periodKind !== "week" && periodKind !== "month")) return;
  const { start, end } = periodBounds(dayKey(new Date()), periodKind);
  await db.$transaction(async tx => {
    const active = { ownerId, archivedAt: null, doneAt: null, endDay: { gte: dayKey(new Date()) } };
    if (await tx.challenge.count({ where: active }) >= 10) return;
    if (await tx.challenge.findFirst({ where: { ...active, startDay: start, endDay: end, target, metric: "minutes" } })) return;
    await tx.challenge.create({ data: { ownerId, metric: "minutes", title: target + " minutes de lecture", periodKind, startDay: start, endDay: end, target, members: { create: { userId: ownerId } } } });
  });
  revalidatePath("/stats");
}
export async function archiveChallenge(form: FormData) {
  const ownerId = await owner();
  await db.challenge.updateMany({ where: { id: String(form.get("id")), ownerId }, data: { archivedAt: new Date() } });
  revalidatePath("/stats");
}
