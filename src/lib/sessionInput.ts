import { z } from "zod";

export const sessionInput = z.object({
  clientId: z.uuid(),
  startedAt: z.iso.datetime(),
  durationSec: z.number().int().min(60).max(14400),
  source: z.enum(["timer", "manual", "estimate"]),
  bookId: z.string().min(1).max(200).nullable(),
}).strict();
export type SessionInput = z.infer<typeof sessionInput>;
