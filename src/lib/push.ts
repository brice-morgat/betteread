/** Notifications push (Web Push / VAPID). Sur iOS, ne marche qu'une fois l'app ajoutée à l'écran d'accueil (16.4+). */
import * as webpush from "web-push";
import { db, type DbClient } from "./db";

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT || "mailto:contact@example.com";

export const pushConfigured = Boolean(PUBLIC_KEY && PRIVATE_KEY);

if (pushConfigured) webpush.setVapidDetails(SUBJECT, PUBLIC_KEY!, PRIVATE_KEY!);

export type PushPayload = { title: string; body: string; url?: string };

/** Enregistre un abonnement (un par endpoint: un même appareil qui se réabonne remplace le sien). */
export async function saveSubscription(
  userId: string,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  client: DbClient = db,
) {
  await client.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
}

export async function removeSubscription(endpoint: string, client: DbClient = db) {
  await client.pushSubscription.deleteMany({ where: { endpoint } });
}

/** Envoie à tous les appareils de l'utilisateur; retire ceux que le navigateur a périmés (410/404). */
export async function sendPush(userId: string, payload: PushPayload, client: DbClient = db): Promise<void> {
  if (!pushConfigured) return;
  const subs = await client.pushSubscription.findMany({ where: { userId } });
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
        );
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await client.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      }
    }),
  );
}
