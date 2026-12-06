import { db } from "./db";
import { dayKey, trimOverlap } from "./readingTime";
import type { SessionInput } from "./sessionInput";

export class SessionError extends Error {}
export function createSession(userId: string, input: SessionInput, now = new Date()) {
  return db.$transaction(async tx => {
    const saved = await tx.readingSession.findUnique({ where: { clientId: input.clientId } });
    if (saved) {
      if (saved.userId !== userId) throw new SessionError("Identifiant de séance indisponible.");
      return saved;
    }
    const start = new Date(input.startedAt);
    const end = new Date(+start + input.durationSec * 1000);
    if (+start < Date.UTC(2000,0,1) || +end > +now + 300000)
      throw new SessionError("La séance doit être terminée à la date indiquée.");
    if (input.bookId && !await tx.shelfItem.findFirst({ where: { bookId: input.bookId, shelf: { userId } }, select: { id: true } }))
      throw new SessionError("Ce livre ne figure plus dans votre bibliothèque.");
    const existing = await tx.readingSession.findMany({
      where: { userId, startedAt: { gt: new Date(+start - 14400000), lt: end } },
      select: { startedAt: true, durationSec: true },
    });
    const interval = trimOverlap({ startedAt: start, durationSec: input.durationSec }, existing);
    if (!interval) throw new SessionError("Cette séance chevauche déjà du temps enregistré.");
    return tx.readingSession.create({ data: {
      ...input, ...interval, userId, localDay: dayKey(interval.startedAt),
    } });
  });
}
