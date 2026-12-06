import { z } from "zod";
import { MAX_CHAPTERS, MAX_TITLE_LENGTH } from "./chaptersCore";

/** Schémas partagés client/serveur: la même validation s'applique avant mise en file hors ligne. */
export const bookRef = z.string().min(3).max(120);

export const noteInput = z.object({
  ref: bookRef,
  content: z.string().trim().min(1, "La note est vide.").max(5000),
  page: z.number().int().min(0).max(100000).nullish(),
  isQuote: z.boolean().default(false),
  // Volontairement sans comparaison au nombre de chapitres: une note écrite hors ligne ne doit pas être refusée.
  chapter: z.number().int().min(1).max(MAX_CHAPTERS).nullish(),
  clientId: z.string().min(8).max(64).optional(),
});
export type NoteInput = z.input<typeof noteInput>;

export const notePatch = z.object({
  content: z.string().trim().min(1).max(5000).optional(),
  page: z.number().int().min(0).max(100000).nullable().optional(),
  isQuote: z.boolean().optional(),
  chapter: z.number().int().min(1).max(MAX_CHAPTERS).nullable().optional(),
});

/** Nombre de chapitres de l'exemplaire (null = retirer). */
export const chaptersTotalInput = z.object({
  ref: bookRef,
  total: z
    .number()
    .int(`Entre 1 et ${MAX_CHAPTERS} chapitres.`)
    .min(1, `Entre 1 et ${MAX_CHAPTERS} chapitres.`)
    .max(MAX_CHAPTERS, `Entre 1 et ${MAX_CHAPTERS} chapitres.`)
    .nullable(),
});

/** Titres personnalisés des chapitres (index 0 = chapitre 1; chaîne vide = titre par défaut). */
export const chaptersTitlesInput = z.object({
  ref: bookRef,
  titles: z
    .array(z.string().max(MAX_TITLE_LENGTH, `Un titre fait au plus ${MAX_TITLE_LENGTH} caractères.`))
    .max(MAX_CHAPTERS, `Au plus ${MAX_CHAPTERS} titres.`),
});

export const chapterReadInput = z.object({
  ref: bookRef,
  chapter: z.number().int().min(1).max(MAX_CHAPTERS),
  read: z.boolean(),
});
export type ChapterReadInput = z.input<typeof chapterReadInput>;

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
  chapter: number | null;
  createdAt: string;
}

export interface ReviewDTO {
  rating: number | null;
  content: string;
  updatedAt: string;
}

export const goalInput = z.object({
  year: z.number().int().min(2000).max(2100),
  target: z
    .number()
    .int("Entrez un nombre entier.")
    .min(1, "L'objectif doit être d'au moins 1 livre.")
    .max(1000, "1000 livres au maximum."),
});
export type GoalInput = z.input<typeof goalInput>;
