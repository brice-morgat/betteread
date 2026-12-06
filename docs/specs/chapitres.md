# Spécification: chapitres, lectures en cours en haut, récap de fin de livre

Statut: à implémenter. Aucun code de production dans ce document.
Périmètre: carrés de chapitres, panneau de chapitre, bandeau « En cours » sur l'accueil, récap de fin de livre.
Hors périmètre: bibliothèques à thèmes, messages entre lecteurs (seul le point d'accroche visuel de la pastille est prévu).

## 0. Constat sur l'existant

- `ReadingNote`: `page Int?`, `isQuote`, `clientId` unique (idempotence hors ligne), index `[userId, bookId]`.
- `ReadingProgress`: une ligne par `(userId, bookId)`; `currentPage` + `percent`. `setProgress` (src/lib/library.ts) passe le livre en « En cours » s'il ne l'est pas, puis `/api/library` (action `progress`) enfile un envoi vers Goodreads (`enqueueProgress`).
- `setStatus(null)` ne supprime pas `ReadingProgress`: les données de lecture survivent à la suppression du statut. Les chapitres suivent la même règle.
- Notes: `POST /api/notes` (zod `noteInput`, `isOtherUser`, `ensureBook`, 503 si fournisseur en panne), `PATCH`/`DELETE /api/notes/[id]`. Écriture hors ligne uniquement pour la création (`saveNote` -> file IndexedDB `kind: "note"`, `id = clientId`). Modification et suppression exigent d'être en ligne.
- Les notes ne partent pas vers Goodreads. Les chapitres non plus: aucune modification de `goodreads*`.
- La liste « En cours » existe déjà dans `src/app/(app)/lists/page.tsx` (`ReadingCard`). L'accueil (`src/app/(app)/page.tsx`) est la page Découvrir (recherche + rangées).

## 1. Source des chapitres: l'utilisateur donne le nombre

Décision: aucune source externe. L'utilisateur indique N, le nombre de chapitres de SON exemplaire, par utilisateur et par livre. Les carrés 1..N s'affichent.

- Saisie: dans le panneau « Chapitres » de la fiche, état « pas encore défini »: champ numérique (`inputMode="numeric"`, `min=1`, `max=200`) + boutons « − » et « + » (44 px) + bouton « Enregistrer ». Les boutons +/− enregistrent après 500 ms de pause (même schéma que `ProgressControl`).
- Plafond: `MAX_CHAPTERS = 200` (constante dans `src/lib/chapters.ts`, reprise par zod). Valeur hors 1..200: erreur « Entre 1 et 200 chapitres. ».
- Vider le champ ou bouton « Retirer les chapitres »: `total = null` (ligne `BookChapters` supprimée). Rien d'autre n'est supprimé.
- Réduire N alors que des données existent: NON destructif.
  - Notes avec `chapter > N` et lignes `ChapterRead` avec `chapter > N` restent en base.
  - Les carrés n'affichent que 1..N. Les notes orphelines apparaissent dans un groupe « Au-delà du chapitre N » sous la grille (panneau) et en fin de récap.
  - Les chapitres lus au-delà de N ne comptent pas dans le pourcentage.
  - Si N augmente de nouveau, tout réapparaît tel quel.
  - Confirmation avant d'enregistrer si au moins une note ou un chapitre lu dépasse le nouveau N: « Des notes ou des chapitres lus dépassent N. Ils sont conservés mais masqués. » (`confirm`, comme les suppressions de `NotesPanel`).
- Pas de pré-remplissage (pas de devinette à partir du nombre de pages).

## 2. Comportement des carrés

Composant `ChapterGrid` (grille de `ChapterSquare`).

- Disposition: `display: grid; grid-template-columns: repeat(auto-fill, 44px); gap: 8px` (Tailwind: `grid grid-cols-[repeat(auto-fill,44px)] gap-2`). Les carrés passent à la ligne: 1, 2 sur la première ligne, puis 3, 4, etc. selon la largeur. Jamais de défilement horizontal, jamais de liste verticale.
- Carré: `h-11 w-11` (44 px), `rounded-md`, numéro centré, `tabular-nums`.
- Non lu: `font-bold`, bordure `border-accent`, fond `bg-surface`, texte `text-foreground`.
- Lu: `font-normal`, fond `bg-border/40`, texte `text-muted`, petite coche « ✓ » en bas à droite (pas seulement la couleur: contraste insuffisant pour les daltoniens).
- Chapitre ouvert (sélectionné): anneau `ring-2 ring-accent`.
- Point « a des notes »: petit point 6 px en bas à gauche si le chapitre a au moins une note (comptage serveur + notes en attente de la file locale). Distinct de la pastille de non-lus.
- Pastille de non-lus: voir section 7 (comptage 0 = rien).
- Tap sur un carré = ouvrir le panneau de ce chapitre (re-tap = fermer). Le tap ne marque PAS comme lu (évite les faux positifs).

Panneau de chapitre `ChapterPanel` (sous la grille, un seul ouvert à la fois):
- Titre « Chapitre 3 » + état (« Lu le 4 déc. » ou « Non lu »).
- Bouton « Marquer comme lu » / « Remettre en non lu » (`aria-pressed`).
- Après « Marquer comme lu »: lien « Chapitre suivant → » (ouvre N+1 s'il existe).
- Notes du chapitre (ordre chronologique), avec modifier/supprimer: on réutilise la mécanique de `NotesPanel` (voir 7).
- `NoteComposer` avec `chapter` fixé au chapitre ouvert.

Cohérence avec la progression:
- Pourcentage dérivé: `chapterPercent(lus, N) = round(lus / N * 100)`, où `lus` ne compte que les chapitres 1..N.
- Règle « ne fait que monter »: en marquant un chapitre lu, `percent` et `currentPage` sont mis à jour via `setProgress(userId, bookId, { percent: dérivé })` UNIQUEMENT si `dérivé > percent` actuel. Si la saisie manuelle est plus haute (ex. 40 % saisi, 1 chapitre sur 20 = 5 %), rien ne change. Remettre un chapitre en non lu ne baisse jamais la progression.
- Pas de drapeau « mode » à gérer: la saisie manuelle (curseur/page) reste libre dans les deux sens, les chapitres ne font que la pousser vers le haut.
- Si le statut est déjà `read`: marquer des chapitres ne touche pas à la progression (reste 100 %).
- Si le statut est absent ou « À lire »: marquer un chapitre lu suit le comportement existant de `setProgress` (le livre passe « En cours »). L'enfilement Goodreads de la progression (`enqueueProgress`) se fait comme dans l'action `progress` de `/api/library`.
- Quand `lus = N` et statut `reading`: bandeau « Tous les chapitres sont lus. Marquer le livre comme terminé ? » avec bouton (action `status: "read"`). Pas de passage automatique à « lu ».

## 3. Données

### 3.1 Diff Prisma exact (prisma/schema.prisma)

```prisma
model User {
  // ... existant ...
  chapterPlans BookChapters[]
  chaptersRead ChapterRead[]
}

model Book {
  // ... existant ...
  chapterPlans BookChapters[]
  chaptersRead ChapterRead[]
}

// Nombre de chapitres de l'exemplaire de cet utilisateur (absent = pas de chapitres).
model BookChapters {
  id        String   @id @default(cuid())
  userId    String
  bookId    String
  total     Int      // 1..200 (validé par zod et lib/chapters.ts)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book      Book     @relation(fields: [bookId], references: [id], onDelete: Cascade)

  @@unique([userId, bookId])
}

// Un chapitre lu = une ligne. Pas de ligne = non lu.
model ChapterRead {
  id      String   @id @default(cuid())
  userId  String
  bookId  String
  chapter Int      // >= 1
  readAt  DateTime @default(now())
  user    User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book    Book     @relation(fields: [bookId], references: [id], onDelete: Cascade)

  @@unique([userId, bookId, chapter])
  @@index([userId, bookId])
}

model ReadingNote {
  // ... existant ...
  page      Int?
  chapter   Int?     // null = note « sans chapitre » (toutes les notes existantes)
  // ...
  @@index([userId, bookId])
  @@index([userId, bookId, chapter])
}
```

- `onDelete: Cascade` partout (comme les modèles voisins): supprimer un utilisateur ou un livre nettoie.
- Pas de clé étrangère entre la note et `ChapterRead`: une note peut viser un chapitre non lu ou au-delà de N (cas hors ligne, réduction de N).
- Pourquoi des lignes `ChapterRead` plutôt qu'un champ JSON/bitmask: idempotent (upsert/deleteMany), fusion de doublons triviale, aucune lecture-modification-écriture concurrente.

### 3.2 Migration SQLite attendue

Dossier `prisma/migrations/20261206100000_chapters/migration.sql` (créé plus tard par `prisma migrate dev --create-only`, jamais lancé pendant la rédaction de cette spec; le client Prisma est verrouillé par le serveur de dev, ne pas faire `generate` tant qu'il tourne).

```sql
-- CreateTable
CREATE TABLE "BookChapters" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BookChapters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookChapters_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChapterRead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "readAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChapterRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChapterRead_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable (colonne nullable: SQLite l'ajoute sans recréer la table, notes existantes à NULL)
ALTER TABLE "ReadingNote" ADD COLUMN "chapter" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "BookChapters_userId_bookId_key" ON "BookChapters"("userId", "bookId");
CREATE UNIQUE INDEX "ChapterRead_userId_bookId_chapter_key" ON "ChapterRead"("userId", "bookId", "chapter");
CREATE INDEX "ChapterRead_userId_bookId_idx" ON "ChapterRead"("userId", "bookId");
CREATE INDEX "ReadingNote_userId_bookId_chapter_idx" ON "ReadingNote"("userId", "bookId", "chapter");
```

À vérifier à la génération réelle: Prisma peut produire une variante (ex. `RedefineTables` pour `ReadingNote`); l'accepter si le résultat est équivalent et que `INSERT ... SELECT` recopie bien toutes les colonnes existantes (y compris `clientId`, `updatedAt`).

### 3.3 Compatibilité et nettoyage

- Notes existantes: `chapter` NULL = « sans chapitre ». Elles restent dans « Mes notes de lecture » et n'entrent jamais dans le récap.
- `src/lib/duplicateBooks.ts` / `mergeBookInto(keepId, dropId)`:
  - `chapterRead`: pour chaque ligne de `dropId`, la déplacer vers `keepId` seulement si `(userId, keepId, chapter)` n'existe pas (clé unique `userId_bookId_chapter`); sinon la laisser (supprimée par la cascade).
  - `bookChapters`: même schéma que `readingProgress` (clé `userId_bookId`): `keep` l'emporte, sinon reprise de la ligne de `drop`.
  - `readingNote`: déjà déplacé par `updateMany` (le champ `chapter` suit, aucun changement).
  - `mergeDuplicates`: ajouter `{ chaptersRead: { some: { userId } } }` et `{ chapterPlans: { some: { userId } } }` dans le `OR` de sélection des livres de l'utilisateur.
- Suppression de statut (`setStatus(null)`): rien à faire, les chapitres sont conservés comme la progression. Le livre sort simplement du bandeau « En cours ».
- Suppression d'une note: aucun effet sur `ChapterRead`.
- Import/synchro Goodreads: aucun changement (chapitres hors Goodreads).

## 4. « Lectures en cours » en haut

Décision d'emplacement: accueil uniquement (`src/app/(app)/page.tsx`), PAS dans le layout. Raisons: le layout enveloppe aussi la fiche, les listes et les réglages (le bandeau y ferait doublon avec « En cours » de `/lists`), et un composant serveur lourd dans le layout ralentit toutes les pages.

- Position: sous le champ de recherche et le bouton de langue (`header`), au-dessus des rangées, dans la branche sans `q` seulement. Pas affiché pendant une recherche.
- Composant serveur `src/components/CurrentReadings.tsx` (async, dans un `<Suspense fallback={null}>` pour ne pas retarder les rangées) qui appelle `listCurrentReadings(userId, 3)`.
- Maximum affiché: 3 cartes, triées par `ReadingProgress.updatedAt` décroissant (la lecture la plus récente d'abord). Si plus de 3: lien « Voir mes N lectures en cours » vers `/lists`.
- État vide: rien du tout (pas de titre, pas de message, pas d'espace). Le bandeau n'existe que s'il y a au moins une lecture en cours.
- Titre de section: « En cours » (h2, même style que les rangées).
- Carte `CurrentReadingCard` (client, `src/components/CurrentReadingCard.tsx`):
  - Couverture (`BookCover`, 56 px de large) et titre: lien vers la fiche du livre (`bookHrefSync`), comme `ReadingCard`.
  - Pourcentage: barre fine + « 42 % » (`progress.percent`).
  - Chapitres: si N défini, ligne compacte de carrés (même `ChapterSquare` en taille 44 px): au plus 8 carrés, en commençant au premier non lu, puis « … » (lien vers la fiche, ancre `#chapitres`) s'il en reste. Si tout est lu: texte « Tous les chapitres sont lus » + lien vers la fiche. Si N non défini: lien discret « Indiquer le nombre de chapitres » vers `/book/[id]#chapitres`.
  - Clic sur un carré: ouvre `ChapterPanel` en place sous la carte (un seul panneau ouvert dans tout le bandeau). Le panneau permet marquer lu et ajouter une note sans quitter l'accueil. Un lien « Voir la fiche » y figure.
  - Le chargement des données de la carte passe par les props serveur (pas d'appel client au premier rendu); les mutations passent par les routes de la section 6 puis `router.refresh()`.
- Couvertures: pas de `healCovers` sur l'accueil (évite des appels réseau sur la page d'accueil); `BookCover` gère l'absence.

## 5. Récap de fin de livre

- Où: fiche du livre (`src/app/(app)/book/[id]/page.tsx`), nouvelle section `<section id="recap">` « Récap de mes chapitres », placée entre « Mes notes de lecture » et « Mon avis ».
- Quand: statut `read` ET au moins une note avec `chapter != null`. Sinon la section est ABSENTE (aucun titre vide, aucun message « rien noté »).
- Déclenchement au passage à « lu »: `useLibrary.call` fait déjà `router.refresh()`; la section apparaît d'elle-même. Pas de redirection ni de fenêtre modale. (Option légère: `ReadingCard` / `BookActions` n'ont rien à changer.)
- Contenu: pour chaque chapitre ayant des notes, par numéro croissant: titre « Chapitre 3 », puis ses notes en ordre chronologique (citations entre « » et en italique, page entre parenthèses si présente). Les notes de chapitres > N (après réduction) sont listées à la suite sous « Au-delà du chapitre N ». Les notes sans chapitre ne figurent pas dans le récap.
- Lien « Rédiger / voir mon avis » vers `#review` (la section avis existe déjà quand le statut est `read`).
- Bouton « Copier le récap »: copie `recapToText(recap, titre du livre)` dans le presse-papiers (`navigator.clipboard.writeText`, repli `textarea` + `execCommand("copy")` comme `ReviewEditor` si déjà présent; message « Copié » `role="status"`).
- Fonction pure `buildRecap(notes: RecapNote[], total: number | null): Recap` dans `src/lib/chapterRecap.ts`:
  - `RecapNote = { content, page, isQuote, chapter: number | null, createdAt: string }`.
  - `Recap = { sections: { chapter: number; beyondTotal: boolean; notes: RecapNote[] }[]; isEmpty: boolean }`.
  - Ignore les notes à `chapter` null, trie les sections par `chapter` croissant, les notes par `createdAt` croissant, marque `beyondTotal` si `total !== null && chapter > total`. `isEmpty` vrai si aucune section.
- `recapToText(recap, title)`: « Récap de mes chapitres: <titre> », ligne vide, puis par section « Chapitre 3 » (ou « Chapitre 14 (au-delà de N) ») et une ligne par note (`- ` + texte; citation: `- « texte »`; ` (p. 120)` si page). Texte brut, sauts de ligne `\n`, aucune date.

## 6. Couche serveur

### 6.1 `src/lib/chapters.ts` (nouveau)

- `export const MAX_CHAPTERS = 200`.
- `export interface ChapterStateDTO { total: number | null; read: number[]; noteCounts: Record<number, number> }` (`read` trié, `noteCounts` clé = n° de chapitre; inclut les chapitres > N pour le groupe « au-delà »).
- `getChapterState(userId, bookId, client = db): Promise<ChapterStateDTO>`.
- `setChapterTotal(userId, bookId, total: number | null, client = db): Promise<ChapterStateDTO>`: `total === null` -> `deleteMany`; sinon `upsert` sur `userId_bookId`. Valide 1..MAX_CHAPTERS (erreur sinon).
- `setChapterRead(userId, bookId, chapter: number, read: boolean, client = db): Promise<{ state: ChapterStateDTO; percent: number | null }>`: `read` -> `upsert` sur `userId_bookId_chapter` (`update: {}` pour ne pas changer `readAt` si déjà lu); sinon `deleteMany`. Rejouer = même résultat (idempotent). `percent` = pourcentage à appliquer à la progression ou `null` (voir règle section 2: calculé par `progressFromChapters`, appliqué par la route, pas par cette fonction).
- Pures (testables): `chapterPercent(readCount: number, total: number): number`; `progressFromChapters(current: number, readCount: number, total: number): number | null` (retourne le nouveau % seulement s'il est supérieur à `current`, sinon `null`); `visibleReadCount(read: number[], total: number): number` (compte les chapitres 1..total); `nextUnread(read: number[], total: number): number | null`.
- `listCurrentReadings(userId, limit = 3): Promise<{ items: CurrentReading[]; totalCount: number }>` avec `CurrentReading = { bookId, href, title, authors: string[], coverUrl?: string, percent: number, chapters: ChapterStateDTO }`. Requête: `ShelfItem` de l'étagère `kind: "reading"` de l'utilisateur, `include book + externalRefs` (pour `bookHrefSync`), progression et chapitres chargés en lot (3 requêtes `findMany` avec `bookId in`, pas de N+1).

### 6.2 `src/lib/notes.ts` et `src/lib/schemas.ts` (modifiés)

- `noteInput`: ajouter `chapter: z.number().int().min(1).max(MAX_CHAPTERS).nullish()`. Volontairement SANS comparaison à N: une note écrite hors ligne ou après réduction de N ne doit pas être refusée.
- `notePatch`: ajouter `chapter: z.number().int().min(1).max(MAX_CHAPTERS).nullable().optional()` (déplacer ou détacher une note).
- `NoteDTO`: ajouter `chapter: number | null`; `toNoteDTO` le renseigne.
- `createNote`: `data.chapter?: number | null` -> `chapter: data.chapter ?? null` dans le `create`. Le chemin « clientId déjà connu » retourne l'existante inchangée (idempotence conservée).
- `updateNote`: le `patch` accepte `chapter`.
- `ReviewEditor.notesText()`: inchangé (les notes avec chapitre restent insérables dans l'avis; optionnel: préfixer « Ch. 3 » plus tard, hors périmètre).

### 6.3 Routes API (zod, session, droits)

Toutes: `auth()` -> 401 « Non connecté », `isOtherUser(req, session.user.id)` -> 401, corps invalide -> 400, `ensureBook(ref)` (503 si `ProviderUnavailableError`, 404 si introuvable), seulement sur les données de `session.user.id`.

- `src/app/api/chapters/route.ts`, `PUT`: `z.object({ ref: bookRef, total: z.number().int().min(1).max(200).nullable() })` -> `setChapterTotal` -> `{ chapters: ChapterStateDTO }`. Écriture en ligne seulement (voir 6.4).
- `src/app/api/chapters/read/route.ts`, `PUT`: `z.object({ ref: bookRef, chapter: z.number().int().min(1).max(200), read: z.boolean() })` -> `setChapterRead`; si `read` et statut différent de `read` et `percent !== null`: `setProgress(userId, bookId, { percent })` puis `enqueueProgress` + `after(() => serverSync(userId, "push"))` exactement comme l'action `progress` de `/api/library` (sans copier-coller: extraire dans `src/lib/library.ts` ou un petit helper `applyProgressAndQueue` partagé, à décider à l'implémentation). Réponse: `{ chapters: ChapterStateDTO, library: LibraryState }`.
- `src/app/api/notes/route.ts`: transmettre `chapter` (passe déjà par `...data`); le `listNotes` renvoyé contient `chapter`.
- `src/app/api/notes/[id]/route.ts`: aucun changement (le `notePatch` étendu suffit).
- Pas de route GET: les pages serveur lisent via `getChapterState` / `listCurrentReadings`.

### 6.4 Écriture hors ligne

- Notes (obligatoire): `chapter` est un champ du payload `noteInput`; `saveNote` le passe tel quel. La file stocke déjà tout le `payload` validé; rien à changer dans `offlineQueue.ts` pour les notes. Idempotence: `clientId` (inchangé). `NotesPanel.loadPending` doit lire `i.payload.chapter` pour afficher les notes en attente dans le bon chapitre et compter le point « a des notes ».
- Chapitre lu/non lu (inclus): nouveau `kind: "chapter"` dans `QueueItem`.
  - `id = "chapter:<userId>:<ref>:<n>"`: un seul élément par chapitre, le dernier état gagne (même idée que `review:<userId>:<ref>`).
  - `payload = { ref, chapter, read }` (état absolu, pas un basculement): rejouer 2 fois donne le même résultat. Idempotent sans `clientId`.
  - Ordre: `flushQueue` trie déjà par `createdAt` et retient les éléments suivants d'un même `ref` après un échec temporaire; les notes et les chapitres sont indépendants, aucun ordre croisé n'est requis.
  - `offlineClient.ts`: étendre `send()` (aiguillage `item.kind`: `note` -> POST `/api/notes`, `review` -> PUT `/api/reviews`, `chapter` -> PUT `/api/chapters/read`); ajouter `saveChapterRead({ ref, chapter, read })` avec le même schéma que `saveNote` (hors ligne ou 5xx/401/408/429 -> file; 4xx -> erreur affichée). Mise à jour optimiste de la grille: le carré passe lu tout de suite, avec une mention discrète « en attente » tant que l'élément est en file.
  - Un `kind: "chapter"` déjà en file est retiré à l'envoi réussi comme les autres. Vérifier les consommateurs de `pendingItems()` (`SyncState`, `NotesPanel`, `SyncManager`) pour qu'ils ignorent ou comptent correctement le nouveau `kind`.
- Nombre de chapitres N: en ligne seulement (rare, réglage de départ). Hors ligne: message « Reconnectez-vous pour définir le nombre de chapitres. ». Les notes avec chapitre restent possibles hors ligne si N est déjà connu.
- Modifier/supprimer une note, comme aujourd'hui, exigent d'être en ligne.

## 7. Interface

Fichiers (composants client sauf mention):
- `src/components/ChapterGrid.tsx`: grille des carrés 1..N + panneau ouvert. Props: `bookRef`, `initial: ChapterStateDTO`, `notes: NoteDTO[]`, `status`, `compact?: boolean` (accueil: 8 carrés à partir du premier non lu), `unread?: Record<number, number>` (messages non lus par chapitre, absent pour l'instant).
- `src/components/ChapterSquare.tsx`: un carré. Props: `chapter`, `read`, `hasNotes`, `selected`, `unread?: number` (défaut 0), `onClick`.
- `src/components/ChapterPanel.tsx`: panneau d'un chapitre (bouton lu, suivant, notes du chapitre, `NoteComposer`).
- `src/components/ChapterSetup.tsx`: champ numérique + boutons − / + pour définir N, bouton « Retirer les chapitres ».
- `src/components/CurrentReadings.tsx` (serveur) et `src/components/CurrentReadingCard.tsx`: bandeau d'accueil.
- `src/components/ChapterRecap.tsx`: section récap + bouton « Copier le récap ».
- `src/components/UnreadBadge.tsx`: pastille (voir ci-dessous).
- Modifiés: `NoteComposer.tsx` (prop optionnelle `chapter?: number | null` fixée par le panneau; sinon champ numérique « Chapitre » facultatif visible si N défini, envoyé dans `saveNote`), `NotesPanel.tsx` (badge « ch. 3 » sur chaque note; filtre par chapitre via prop optionnelle `chapter`), `book/[id]/page.tsx` (section « Chapitres » avec `id="chapitres"` visible si statut `reading` ou `read`, ou si N défini; section récap), `(app)/page.tsx` (bandeau), `lib/offlineClient.ts`, `lib/offlineQueue.ts` (type `kind`), `lib/schemas.ts`, `lib/notes.ts`, `lib/duplicateBooks.ts`.
- `ReadingCard` (page `/lists`): inchangé dans cette livraison, ou ajout d'une ligne `ChapterGrid compact` plus tard (hors périmètre, la fiche et l'accueil suffisent).

Accessibilité:
- Chaque carré: `<button type="button" aria-label="Chapitre 3, non lu" aria-pressed={selected}>` ; libellé « Chapitre 3, lu » si lu; si des notes: « Chapitre 3, non lu, 2 notes »; si pastille: ajouter « , 4 messages non lus ».
- `aria-pressed` du carré = chapitre ouvert (sélectionné). Le bouton « Marquer comme lu » du panneau a son propre `aria-pressed={lu}`.
- Grille: `role="group" aria-label="Chapitres"`. Panneau: `role="region" aria-label="Chapitre 3"`, focus placé sur son titre à l'ouverture, Échap le ferme et rend le focus au carré.
- Cibles tactiles ≥ 44 px (carrés et boutons +/−). Zone de focus visible (`focus-visible:ring-2`).
- Annonces `role="status"` pour « Chapitre 3 marqué comme lu » et « en attente de synchronisation ».

Pastille de non-lus (composant seulement):
- `UnreadBadge({ count }: { count: number })`: `count <= 0` ou non entier -> `null` (rien); `count > 99` -> « 99+ ». Rendu: petit rond `absolute -right-1 -top-1`, `bg-accent text-accent-foreground`, `text-[10px]`, `min-w-[18px]`, `aria-label="N message(s) non lu(s)"`.
- `ChapterSquare` l'utilise avec sa prop `unread` (0 par défaut). Aucun modèle de messages, aucune route, aucune donnée: le social est prévu plus tard et branchera simplement `unread`.

## 8. Tests Vitest (cas précis)

Fichiers: `src/lib/chapters.test.ts`, `src/lib/chapterRecap.test.ts`, compléments dans `src/lib/duplicateBooks.test.ts`, `src/lib/offlineQueue.test.ts`, `src/lib/schemas` (nouveau `schemas.test.ts` si absent). Fonctions pures d'abord; les tests base de données suivent le modèle des tests existants (`syncOps.test.ts`, `duplicateBooks.test.ts`).

- `chapterPercent`: 0/20 -> 0; 1/20 -> 5; 1/3 -> 33; 3/3 -> 100.
- `progressFromChapters`: courant 40, 1/20 lus -> `null`; courant 0, 5/20 -> 25; courant 25, 5/20 -> `null` (pas de hausse); 20/20 -> 100.
- `visibleReadCount`: lus [1,2,25] avec N=20 -> 2.
- `nextUnread`: [1,2,4], N=5 -> 3; tous lus -> `null`.
- `setChapterTotal`: 0, 201, 1.5 rejetés; `null` supprime la ligne; N=3 -> N=1 conserve les `ChapterRead` et les notes des chapitres 2 et 3.
- `setChapterRead`: marquer 2 fois = une seule ligne (idempotent); démarquer un chapitre non lu = pas d'erreur; `readAt` inchangé au second marquage.
- Notes: `noteInput` accepte `chapter` 1 et 200, refuse 0, 201, 2.5; accepte `chapter` absent/null (compatibilité). `createNote` avec même `clientId` et `chapter` rejoué -> une seule note, chapitre conservé. `updateNote` avec `chapter: null` détache.
- `mergeBookInto`: les `ChapterRead` de `drop` passent à `keep`; un chapitre lu des deux côtés n'est pas dupliqué (pas d'erreur d'unicité); `BookChapters` de `keep` l'emporte, repris de `drop` s'il manque; les notes gardent leur `chapter`.
- `buildRecap`: aucune note avec chapitre -> `isEmpty` vrai; notes sans chapitre ignorées; tri des sections (chapitre 10 après 2, pas ordre alphabétique); notes d'un chapitre en ordre chronologique; `beyondTotal` vrai pour chapitre 14 avec N=12; N null -> jamais `beyondTotal`.
- `recapToText`: citation entourée de « », page `(p. 120)`, ligne « (au-delà de N) », aucune section vide, texte stable pour un exemple fixe.
- `flushQueue` avec `kind: "chapter"`: l'élément est envoyé via `send`, retiré sur `ok`, conservé avec `failure: "retry"` sur 5xx; deux marquages successifs du même chapitre ne laissent qu'un élément (même `id`), le dernier état gagne.
- Rendu (si l'infra de test composants existe, sinon manuel): `UnreadBadge count=0` -> rien; 5 -> « 5 »; 120 -> « 99+ »; `ChapterSquare` libellés aria pour non lu, lu, avec notes.

Vérifications manuelles:
- Définir N=12 sur un livre en cours; les carrés passent à la ligne sur mobile (≈ 360 px) et sur ordinateur; cibles ≥ 44 px.
- Tap sur 3: panneau; « Marquer comme lu »: le 3 passe en normal + coche; le pourcentage monte; avec 40 % saisi à la main et 1/20 chapitres lus, le pourcentage reste à 40 %.
- Note ajoutée dans le chapitre 3: point sur le carré; visible aussi dans « Mes notes de lecture » avec « ch. 3 ».
- Mode avion: note dans un chapitre + marquer lu; recharger; rétablir le réseau: tout part une seule fois (aucun doublon), ordre indifférent.
- Réduire N de 12 à 2 avec des notes en 5: confirmation, notes conservées sous « Au-delà du chapitre 2 », réaugmenter: elles reviennent.
- Accueil: bandeau absent sans lecture en cours; 4 lectures en cours -> 3 cartes + lien « Voir mes 4 lectures en cours »; clic carte -> fiche; clic carré -> panneau en place.
- Passer un livre à « lu » avec notes de chapitre: section « Récap de mes chapitres » apparaît; sans note de chapitre: section absente; « Copier le récap » colle le texte attendu.
- Retirer le statut puis le remettre: chapitres et notes intacts. Fusion de doublons (page réglages si exposée): chapitres lus conservés.

## 9. Hors périmètre et risques

Hors périmètre:
- Bibliothèques à thèmes (type Goodreads), messages entre lecteurs et leur comptage (seul `UnreadBadge` est livré), titres de chapitres, import des chapitres depuis un catalogue, envoi des chapitres ou notes à Goodreads, modification de notes hors ligne, bandeau dans le layout global, statistiques de lecture.

Risques et parades:
- Client Prisma verrouillé par le serveur de dev: arrêter le serveur avant `prisma migrate dev` + `generate`; ne pas lancer ces commandes pendant la rédaction. Tant que le client n'est pas régénéré, le code TypeScript référençant `chapter`, `bookChapters`, `chapterRead` ne compile pas.
- Conflit progression/chapitres: évité par la règle « les chapitres ne font que monter ». Limite connue: remettre en non lu ne rétrograde jamais; l'utilisateur ajuste le curseur à la main.
- Progression poussée vers Goodreads par les chapitres: même chemin que le curseur (`enqueueProgress`), donc seulement si l'écriture Goodreads est activée; à vérifier pour ne pas multiplier les envois (un marquage = au plus un envoi, déjà dédoublonné par `syncOps`).
- Cache PWA / pages serveur: après une mutation, `router.refresh()`; l'accueil étant une page serveur, vérifier qu'elle n'est pas mise en cache par le service worker avec l'ancien bandeau.
- Données orphelines après réduction de N: conservées volontairement; documenter dans l'interface pour éviter l'impression de perte.
- Modèle `kind: "chapter"` dans la file: tout code qui suppose `"note" | "review"` (`offlineClient.send`, filtres de `NotesPanel`, `SyncState`) doit être revu, sinon un chapitre en file serait envoyé comme un avis.
- Fusion de doublons: oublier une table dans `mergeBookInto` laisserait des chapitres supprimés en cascade; couvert par le test dédié.
