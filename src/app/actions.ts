"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { db } from "@/lib/db";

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
  revalidatePath("/settings");
}
