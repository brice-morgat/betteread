# Spécification: objectifs de lecture annuels

Statut: à implémenter. Aucun code de production dans ce document.
Principe: un seul objectif par utilisateur et par année («Lire N livres en 2027»), progression calculée à la volée à partir de `ReadingProgress.finishedAt`. Aucune donnée dupliquée, donc la synchro Goodreads (qui réécrit `finishedAt`) met la progression à jour sans code supplémentaire.

## 1. Comportement utilisateur

- **Fixer**: sur « Mes listes » (`/lists`), bloc « Objectif de lecture <année> ». Sans objectif: texte « Fixez-vous un objectif pour 2027 » + champ numérique « Nombre de livres » + bouton « Définir l'objectif ».
- **Valeur**: entier de 1 à 1000. 0, négatif, décimal, vide: refusés avec message « Entrez un nombre de livres entre 1 et 1000. ».
- **Unicité**: un objectif par (utilisateur, année). Redéfinir la même année = modifier (upsert), jamais de doublon.
- **Affichage** (objectif existant): titre « Objectif 2027 », barre de progression, pourcentage, et « x sur N livres » (« 1 sur 12 livre » au singulier: « 1 livre sur 12 »). Le pourcentage est arrondi à l'entier inférieur (99,6 % s'affiche 99 %, jamais 100 % avant d'avoir atteint l'objectif).
- **Avance/retard** (année en cours uniquement, objectif non atteint): attendu = `round(N × jourDeLAnnée / joursDansAnnée)`; écart = lus − attendu.
  - écart > 0: « 2 livres d'avance »; écart < 0: « 3 livres de retard »; 0: « Dans les temps ».
  - Pas d'écart affiché pour une année passée ou future.
- **Au-delà de 100 %**: barre pleine (plafonnée visuellement), pourcentage réel (« 125 % »), texte « Objectif atteint: 15 sur 12 livres ». Pas de plafonnement du compte.
- **Objectif atteint**: libellé « Objectif atteint » à la place de l'avance/retard.
- **Année passée**: affichée en lecture seule + modifiable; texte final « 9 sur 12 livres lus en 2026 ». Année future: affichée, barre à 0 %, sans avance/retard.
- **Changement d'année**: boutons « ‹ 2026 » et « 2028 › » dans le bloc (paramètre `?year=2027` de `/lists`, valeur par défaut = année en cours dans le fuseau de l'app). Bornes: 2000 à année en cours + 1. Aucun report automatique d'un objectif sur l'année suivante.
- **Modifier**: bouton « Modifier » → même champ prérempli + « Enregistrer » / « Annuler ». Baisser l'objectif sous le nombre de livres déjà lus est permis.
- **Supprimer**: bouton « Supprimer l'objectif » avec `window.confirm` (comme `DeleteListButton`). Ne touche à aucun livre.
- **Livres sans date** (voir §2): si > 0, ligne discrète « 4 livres lus sans date de fin ne sont pas comptés », avec lien vers la liste « Lus » (ancre de la section existante).
- **Page d'accueil**: version compacte (titre, barre, « x sur N ») affichée au-dessus des rangées de découverte, hors recherche, seulement si un objectif existe pour l'année en cours. Pas d'invitation à en créer un sur l'accueil.

## 2. Règle de comptage

Un livre compte pour l'année Y si, pour l'utilisateur:
1. il est sur l'étagère « lu » (`Shelf.kind = "read"` via `ShelfItem`), ET
2. son `ReadingProgress.finishedAt` n'est pas nul, ET
3. l'année de `finishedAt`, lue dans le fuseau `Europe/Paris`, vaut Y.

- **Source du statut**: la présence sur l'étagère « lu » fait foi (`getState` fait de même). `finishedAt` seul ne suffit pas: `importGoodreads` ne garde pas de date de fin sur un livre non lu, mais la règle reste défensive.
- **Dédoublonnage**: `ReadingProgress` est unique par (userId, bookId), donc un livre compte au plus une fois. `findSameWork` (`duplicateBooks.ts`) fusionne déjà les fiches en double: pas de dédoublonnage supplémentaire par titre.
- **Date de fin absente** (cas: livre « lu » importé de Goodreads sans `dateRead`): NON compté, signalé à part (§1). Justification: les replis possibles sont faux. `startedAt` est souvent absent; la date d'ajout à l'étagère (`ShelfItem.addedAt`) est la date d'import, donc importer une bibliothèque de 500 livres en 2027 gonflerait l'objectif 2027. Compter à tort est pire que ne pas compter, et l'utilisateur peut corriger la date (Goodreads ou fiche livre). `setStatus("read")` pose toujours `finishedAt = now`, donc ce cas ne vient que des imports/fusions.
- **Fuseau**: `Europe/Paris` (constante `GOAL_TIMEZONE` dans `goals.ts`). Pourquoi: les dates Goodreads sont stockées à minuit UTC (`fromDay`), soit 01h ou 02h à Paris, le même jour, donc toujours dans la bonne année; les dates posées par l'app (`new Date()`) tombent dans la bonne année vue de Paris, y compris le soir du 31 décembre et la nuit du 1er janvier (en UTC, un livre fini le 1er janvier à 00h30 serait compté dans l'année précédente). Calcul via `Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric" })`, sans bibliothèque.
- **Relectures**: `ReadingProgress` ne garde qu'une `finishedAt` par livre. Un livre relu repasse en « en cours » (`finishedAt = null`), il n'est alors compté dans aucune année, puis recompté à la date de la nouvelle fin, dans la nouvelle année seulement. Limite connue: l'ancienne année perd ce livre (voir §7).
- **Année en cours pendant une relecture**: le livre ne compte pas tant que la relecture n'est pas terminée.

## 3. Modèle de données

Diff `prisma/schema.prisma`:

```prisma
 model User {
   ...
   grSnapshots GoodreadsSnapshot[]
+  readingGoals ReadingGoal[]
 }

+// Objectif de lecture annuel: un seul par utilisateur et par année.
+model ReadingGoal {
+  id        String   @id @default(cuid())
+  userId    String
+  year      Int
+  target    Int      // nombre de livres, 1..1000 (validé côté serveur)
+  createdAt DateTime @default(now())
+  updatedAt DateTime @updatedAt
+  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
+
+  @@unique([userId, year])
+}
```

- `onDelete: Cascade` sur `user` (comme les autres modèles). Pas de lien vers `Book`.
- Pas d'index supplémentaire: l'unique `(userId, year)` couvre la recherche par utilisateur.
- Pas de contrainte CHECK en SQL (Prisma ne les gère pas): bornes validées par zod ET dans `setGoal`.

Migration attendue, dossier `prisma/migrations/20261206120000_reading_goal/migration.sql` (après `20261205130000_goodreads_account_confirmed`; format identique aux migrations existantes, sera générée à l'implémentation par `prisma migrate dev --create-only`, puis comparée à ce SQL):

```sql
-- CreateTable
CREATE TABLE "ReadingGoal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "target" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReadingGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ReadingGoal_userId_year_key" ON "ReadingGoal"("userId", "year");
```

Les tests existants rejouent toutes les migrations dans une base jetable (découpage sur `;`, commentaires `--` retirés): le fichier ne doit contenir ni `;` dans un commentaire ni plusieurs instructions mal terminées.

## 4. Couche serveur

### 4.1 Fonctions pures: `src/lib/goals.ts` (aucun accès base)

```ts
export const GOAL_TIMEZONE = "Europe/Paris";
export const GOAL_MIN_YEAR = 2000;
export const GOAL_MAX_TARGET = 1000;

export function yearOf(date: Date, tz?: string): number;          // année civile de `date` dans le fuseau
export function currentYear(now?: Date, tz?: string): number;
export function countReadInYear(
  rows: { finishedAt: Date | null }[], year: number, tz?: string,
): { counted: number; undated: number };                           // undated = lignes avec finishedAt null

export interface GoalProgress {
  year: number; target: number; read: number;
  percent: number;        // floor(read/target*100), non plafonné
  barPercent: number;     // min(percent, 100), pour la largeur et aria-valuenow
  remaining: number;      // max(target - read, 0)
  reached: boolean;       // read >= target
  period: "past" | "current" | "future";
  paceDelta: number | null; // lus - attendu; null si hors année en cours ou objectif atteint
  undated: number;
}
export function computeGoalProgress(
  goal: { year: number; target: number }, counts: { counted: number; undated: number }, now?: Date, tz?: string,
): GoalProgress;
export function paceLabel(p: GoalProgress): string | null;         // « 2 livres d'avance » | « 1 livre de retard » | « Dans les temps » | null
```

Jour de l'année et jours dans l'année pour `paceDelta` calculés dans le fuseau (année bissextile: 366).

### 4.2 Validation: `src/lib/schemas.ts` (partagé client/serveur)

```ts
export const goalInput = z.object({
  year: z.number().int().min(2000).max(2100),
  target: z.number().int("Entrez un nombre entier.").min(1, "L'objectif doit être d'au moins 1 livre.").max(1000, "1000 livres au maximum."),
});
export type GoalInput = z.input<typeof goalInput>;
```

L'année doit en plus être ≤ année en cours + 1 (vérifié dans `setGoal`, car dépend de l'horloge).

### 4.3 Accès base: `src/lib/goalsDb.ts` (fonctions prenant `userId` et `client: DbClient = db`)

```ts
export async function getGoal(userId: string, year: number, client?: DbClient): Promise<{ year: number; target: number } | null>;
export async function setGoal(userId: string, input: GoalInput, client?: DbClient): Promise<void>;       // upsert sur userId_year; relance goalInput.parse
export async function deleteGoal(userId: string, year: number, client?: DbClient): Promise<void>;        // deleteMany where { userId, year }: idempotent
export async function readCountsForYear(userId: string, year: number, client?: DbClient): Promise<{ counted: number; undated: number }>;
export async function getGoalProgress(userId: string, year: number, now?: Date, client?: DbClient): Promise<GoalProgress | null>;
```

`readCountsForYear`: une seule requête `readingProgress.findMany({ where: { userId, book: { shelfItems: { some: { shelf: { userId, kind: "read" } } } } }, select: { finishedAt: true } })`, puis `countReadInYear` en JS (le filtre d'année dépend du fuseau, impossible en SQLite sans fonctions de date; la volumétrie d'une bibliothèque privée reste faible). Chaque requête filtre sur `userId` de la session, jamais sur une donnée reçue.

### 4.4 Points d'entrée: server actions dans `src/app/actions.ts`

Même patron que l'existant (`sessionUserId()`, `revalidatePath`):

```ts
export async function saveReadingGoal(input: unknown): Promise<{ error?: string }>;   // goalInput.safeParse -> setGoal -> revalidatePath("/lists") et "/"
export async function removeReadingGoal(year: unknown): Promise<{ error?: string }>;  // z.number().int() -> deleteGoal -> revalidate
```

- Session obligatoire (`Non connecté` sinon), `userId` pris de la session uniquement.
- Erreurs de validation renvoyées comme `{ error }` (message français du schéma); pas d'exception pour une saisie invalide.
- Pas de route API, pas d'écriture hors ligne: l'objectif se règle rarement, la mise en file hors ligne reste réservée aux notes et avis (voir §7). Hors ligne, le bouton échoue avec « Connexion requise pour modifier l'objectif. ».

## 5. UI

| Fichier | Rôle |
|---|---|
| `src/components/ReadingGoalCard.tsx` (nouveau, client) | Bloc complet: barre, textes, mode édition, suppression, navigation d'année. Props: `progress: GoalProgress \| null`, `year: number`, `compact?: boolean`. |
| `src/components/GoalBar.tsx` (nouveau, présentation pure) | Barre seule, réutilisée en compact sur l'accueil. Props: `percent`, `barPercent`, `label`. |
| `src/app/(app)/lists/page.tsx` (modifié) | Lit `searchParams.year` (borné, défaut = année en cours), appelle `getGoalProgress`, rend `<ReadingGoalCard>` en première section, avant « En cours ». |
| `src/app/(app)/page.tsx` (modifié) | Hors recherche, `auth()` puis `getGoalProgress(userId, currentYear())`; si non nul, `<ReadingGoalCard compact>` entre `header` et `BookPanelProvider`. |
| `src/app/actions.ts` (modifié) | `saveReadingGoal`, `removeReadingGoal`. |
| `src/lib/schemas.ts` (modifié) | `goalInput`. |
| `src/components/Nav.tsx` | Inchangé (pas de nouvelle page). |

Accessibilité:
- Barre: `<div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={barPercent} aria-label="Objectif de lecture 2027: 3 livres sur 12">` (la valeur plafonnée à 100; le texte visible donne le pourcentage réel). `aria-valuetext="25 %, 3 livres sur 12"`.
- Texte de progression en dehors de la barre, dans le flux (lisible sans la couleur); l'avance/retard est du texte, jamais seulement une couleur.
- Champ: `<label htmlFor>` « Nombre de livres », `inputMode="numeric"`, `min=1`, `max=1000`, erreur dans un élément `role="alert"`.
- Navigation d'année: `<nav aria-label="Année de l'objectif">`, liens avec libellé explicite « Année 2026 ».
- Statut de sauvegarde annoncé via `aria-live="polite"`.
- Tailwind avec les classes déjà utilisées (`border-border`, `bg-surface`, `text-muted`, `bg-accent`); l'animation de la barre (`transition-[width]`) désactivée sous `motion-reduce`.

États vides:
- Pas d'objectif: invitation + formulaire (§1).
- Objectif sans aucune lecture: barre à 0 %, « 0 sur 12 livres », message « Aucun livre terminé en 2027 pour l'instant. ».
- Année sans objectif mais avec lectures: « 7 livres lus en 2026 » + formulaire pour fixer l'objectif.

## 6. Tests

Dans le style existant: fichiers `*.test.ts` Vitest; la partie base utilise la base SQLite jetable créée depuis toutes les vraies migrations (copie de l'amorçage de `duplicateBooks.test.ts`), donc la migration `reading_goal` est testée aussi.

### `src/lib/goals.test.ts` (pur, sans base)
- Année sans lecture: `counted = 0`, `percent = 0`, `barPercent = 0`.
- `finishedAt` au 31/12/2026 23:59:59 UTC+1 → 2026; au 01/01/2027 00:00:00 heure de Paris → 2027 (Paris, pas UTC).
- `finishedAt` 31/12/2026 23:30 UTC (= 00:30 Paris le 1er janvier) → 2027.
- Date Goodreads minuit UTC le 1er janvier 2027 → 2027; minuit UTC le 31 décembre 2026 → 2026.
- `finishedAt` nul → `undated`, non compté.
- Pourcentage: 1/3 → 33; 99/100 → 99; 100/100 → 100; 15/12 → 125, `barPercent` 100, `reached`, `remaining` 0.
- Pace: année en cours à mi-année avec objectif 12: 6 lus → « Dans les temps »; 8 lus → « 2 livres d'avance »; 5 lus → « 1 livre de retard »; singulier/pluriel.
- Pace nul: année passée, année future, objectif atteint.
- Année bissextile (2028): 366 jours.
- Premier janvier: attendu `round(N/365)`; 31 décembre: attendu = N.
- `paceLabel` retourne `null` quand `paceDelta` est nul.
- `goalInput`: objectif 0 refusé, -3 refusé, 1.5 refusé, 1001 refusé, `"12"` (chaîne) refusé, 1 et 1000 acceptés, année 1999 et 2101 refusées.

### `src/lib/goalsDb.test.ts` (base jetable)
- `setGoal` crée, un second appel même année modifie (une seule ligne), autre année crée une deuxième ligne.
- `setGoal` avec cible 0 rejette; année > année en cours + 1 rejette; aucune ligne créée dans les deux cas.
- Deux utilisateurs: l'objectif et le compte de l'un n'apparaissent pas chez l'autre; `deleteGoal(userA, y)` ne supprime pas celui de B; `getGoalProgress` de B ne compte pas les lectures de A.
- Suppression en cascade: supprimer l'utilisateur supprime ses objectifs.
- `deleteGoal` d'un objectif inexistant: pas d'erreur.
- Comptage: livre « lu » avec `finishedAt` dans l'année compté; livre « en cours » avec `finishedAt` (donnée incohérente) non compté; livre « à lire » non compté; livre lu l'an précédent non compté.
- Livre lu sans `finishedAt`: non compté, `undated = 1`.
- Doublons: un livre dans « lu » et dans une liste personnalisée est compté une seule fois; deux fiches fusionnées par `findSameWork` donnent un seul compte.
- Relecture: livre lu en 2026, repassé « en cours » via `setStatus` → absent des deux années; puis relu → compté en 2027 seulement.
- Via `setStatus(userId, bookId, "read")` (date = maintenant): compté dans l'année en cours.
- Import Goodreads (`importGoodreadsRows`) avec `dateRead` de 2027: compté en 2027; sans `dateRead`: `undated`.
- Après une synchro qui change `finishedAt` d'une année à l'autre: la progression suit sans autre action.
- Année sans aucune ligne: `getGoalProgress` renvoie `null` sans objectif; avec objectif: 0 lus.

### Actions (si le patron d'appel le permet, sinon vérifiées via les fonctions)
- Sans session: `saveReadingGoal` et `removeReadingGoal` lèvent « Non connecté ».
- Entrée invalide: `{ error }` en français, aucune écriture.

## 7. Hors périmètre et risques

Hors périmètre:
- Plusieurs objectifs par année, objectifs en pages ou en heures, objectifs par genre.
- Historique des relectures (table de journal de lectures), partage ou comparaison avec des proches, notifications ou rappels.
- Écriture hors ligne de l'objectif (file `offlineQueue`), synchronisation de l'objectif vers Goodreads, export.
- Report automatique d'objectif d'une année à l'autre, suggestion de valeur.
- Page ou onglet dédié « Objectifs » (la barre de navigation reste inchangée).

Risques:
- **Relectures**: un seul `finishedAt` par livre; relire un livre d'une année passée retire ce livre du compte de cette année. Accepté pour la V1 (rare); la correction propre exige un journal de lectures.
- **Livres sans date**: sous-comptage possible, signalé par la ligne « sans date de fin ». À surveiller après un gros import.
- **Fuseau fixe** `Europe/Paris`: un utilisateur dans un autre fuseau voit au plus quelques heures d'écart autour du 1er janvier. Rendre le fuseau configurable plus tard si besoin.
- **`Intl` et fuseaux** dépendent des données ICU de Node; vérifier que les tests passent sous la version de Node de déploiement.
- **Performance**: lecture de tous les `ReadingProgress` de l'utilisateur à chaque affichage de `/lists` et de l'accueil; négligeable à l'échelle privée (quelques milliers de lignes au plus). Si besoin, restreindre la requête à une fenêtre `finishedAt` élargie de deux jours autour de l'année, puis filtrer en JS.
- **Cache de page PWA**: la progression est rendue côté serveur; une page mise en cache par le service worker peut afficher un compte périmé hors ligne (cohérent avec le reste des listes).
- **Client Prisma**: le modèle `ReadingGoal` n'existe pas dans le client généré tant que `prisma generate` n'a pas été relancé; à faire serveur de dev arrêté, avant les tests de base.
- **Migration**: ajoute une table, aucune donnée existante modifiée; sans risque de perte.
