import { z } from "zod";

/** Schémas partagés client/serveur: la même validation s'applique avant mise en file hors ligne. */
export const bookRef = z.string().min(3).max(120);

export const noteInput = z.object({
  ref: bookRef,
  content: z.string().trim().min(1, "La note est vide.").max(5000),
  page: z.number().int().min(0).max(100000).nullish(),
  isQuote: z.boolean().default(false),
  clientId: z.string().min(8).max(64).optional(),
});
export type NoteInput = z.input<typeof noteInput>;

export const notePatch = z.object({
  content: z.string().trim().min(1).max(5000).optional(),
  page: z.number().int().min(0).max(100000).nullable().optional(),
  isQuote: z.boolean().optional(),
});

export const reviewInput = z.object({
  ref: bookRef,
  // Goodreads accepte les quarts d'étoile (4,75): on les conserve pour ne jamais les écraser.
  rating: z
    .number()
    .min(0.25)
    .max(5)
    .refine((n) => Math.abs(n * 4 - Math.round(n * 4)) < 1e-9, "La note va par pas de 0,25.")
    .nullable(),
  content: z.string().trim().max(20000),
});
export type ReviewInput = z.input<typeof reviewInput>;

export interface NoteDTO {
  id: string;
  content: string;
  page: number | null;
  isQuote: boolean;
  createdAt: string;
}

export interface ReviewDTO {
  rating: number | null;
  content: string;
  updatedAt: string;
}
