# Spécification: temps de lecture, défis, XP et niveaux, classement

Statut: à implémenter. Aucun code de production dans ce document. Date: 2026-12-06.
Périmètre: séances de lecture (minuteur, saisie manuelle, estimation), statistiques jour/semaine/mois, défis temporels, gamification (XP, niveaux, badges, cosmétiques), classement entre amis.
Hors périmètre: notifications push (PWA), import de temps depuis d'autres applis, boutique ou monnaie, classement public mondial, ligues avec descente.

Ambition produit: « plus on lit, plus on est le boss ». Le moteur est la LECTURE réelle, mesurée sans friction, récompensée de façon transparente, jamais punitive.

## 0. Constat sur l'existant et raccords

- Objectif annuel: `ReadingGoal` (`userId`, `year`, `target`), calculs purs dans `src/lib/goals.ts` (`computeGoalProgress`, `countReadInYear`, `GOAL_TIMEZONE = "Europe/Paris"`, `paceLabel`, `livres`, `progressText`), accès base dans `goalsDb.ts`, UI `ReadingGoalCard` + `GoalBar`. Ils restent INCHANGÉS (voir 3.6).
- `ReadingProgress` (`currentPage`, `percent`, `startedAt`, `finishedAt`), `setProgress` (src/lib/library.ts), action `progress` de `/api/library`, `enqueueProgress` vers Goodreads.
- Chapitres: `ChapterRead` (une ligne par chapitre lu, `readAt`), `setChapterRead` idempotent (spec chapitres.md).
- File hors ligne: `src/lib/offlineQueue.ts` (`QueueItem.kind: "note" | "review" | "chapter"`, `classifyStatus`, `withBookLock`, `flushQueue`) et `offlineClient.ts` (`send()` aiguille selon `kind`). On ajoute `kind: "session"` (6.5).
- `Review` (`rating`, `content`, `visibility`), `ReadingNote`. Les genres des livres viennent des fournisseurs (`src/lib/providers/genres.ts`, `GenreTags`), PAS de la base: voir risque R6.
- Thèmes: variables CSS exposées par Tailwind (`bg-surface`, `border-border`, `text-muted`, `bg-accent`, `text-accent-foreground`, `text-danger`, `text-foreground`). Toute nouvelle UI les utilise, aucune couleur en dur.
- Pas de modèle d'amis aujourd'hui. `docs/specs/social.md` n'existait pas à la rédaction: les raccords au social sont marqués **« à raccorder »** (section 9).
- Vocabulaire de `docs/specs/mobile.md` repris tel quel: `BottomNav`, `AppHeader`, `Sheet` (feuille modale, `snap="auto|half|full"`), `Segmented`/`Tabs`, `ProgressStepper`, `CoverRow`, variables `--nav-h`, `--safe-b`, cibles 44 px, champs 16 px, `prefers-reduced-motion` coupé globalement.

## 1. Temps de lecture

### 1.1 Principe: trois façons d'enregistrer, la plus simple d'abord

| Mode | Friction | `source` | Fiabilité (XP / classement) |
|---|---|---|---|
| Minuteur « Je lis » | 1 appui pour démarrer, 1 pour finir | `timer` | totale |
| Saisie après coup (« J'ai lu 25 min ») | 3 appuis (durée, livre, valider) | `manual` | totale pour l'XP si récente (<= 7 jours), plafonnée pour le classement |
| Estimation depuis les pages/chapitres | 1 appui sur une suggestion | `estimate` | XP à 50 %, EXCLUE du classement « temps » |

Aucun mode n'est obligatoire: le suivi de lecture existant (progression, chapitres, statuts) reste utilisable sans jamais déclencher de séance.

### 1.2 Minuteur « Je lis »

État du minuteur, CÔTÉ APPAREIL (pas de table serveur en v1: l'état est éphémère, la séance n'existe qu'à la fin):

```
localStorage["br:timer:v1"] = {
  v: 1,
  bookRef: string | null,      // null = lecture libre
  title: string | null,        // pour l'afficher sans réseau
  startedAt: number,           // epoch ms (démarrage initial)
  pausedMs: number,            // cumul des pauses terminées
  pausedAt: number | null,     // epoch ms si en pause
  lastSeenAt: number,          // battement de coeur, toutes les 30 s tant que la page est visible
  startPage: number | null     // page au démarrage (ReadingProgress.currentPage)
}
```

- Durée écoulée = `(pausedAt ?? now) - startedAt - pausedMs`, calculée à l'affichage à partir d'horodatages (JAMAIS un compteur incrémenté par `setInterval`: l'onglet en arrière-plan ou la PWA gelée sur iOS ne le fausserait pas). L'affichage se rafraîchit chaque seconde seulement quand la page est visible (`visibilitychange`).
- Reprise après fermeture de la PWA: au montage de `ReadingTimerProvider` (layout `(app)`), lecture de la clé; si présente, le minuteur est restauré (en marche ou en pause). Pas de perte tant que le stockage n'est pas purgé.
- Minuteur « oublié »: à la restauration ou à « Terminer », si le minuteur est EN MARCHE et `now - lastSeenAt > 10 min`, on n'accepte pas silencieusement des heures fantômes. Feuille « Tu lisais encore ? » avec 3 choix: « Oui, jusqu'à maintenant » (seulement si l'écart <= `MAX_SESSION_SECONDS`), « Arrêter à ma dernière activité » (durée = `lastSeenAt - startedAt - pausedMs`, choix par défaut), « Saisir la durée » (stepper).
- Une seule séance de minuteur à la fois par appareil. Démarrer un second livre alors qu'un minuteur tourne: feuille « Terminer la séance en cours ? » (jamais deux minuteurs).
- Wake Lock: option « Garder l'écran allumé pendant la séance » (réglage, défaut NON, `navigator.wakeLock` si disponible). Hors périmètre v1 si indisponible.
- Pas de notification sonore, pas de décompte stressant. Un minuteur n'est pas un compte à rebours; il compte vers le haut.

Écrans du minuteur (voir 7): carte sur l'accueil, pastille « mini-minuteur » persistante au-dessus de la barre basse (hauteur 48 px, `bottom: calc(var(--nav-h) + var(--safe-b) + 0.5rem)`), `TimerSheet` (plein écran sur mobile) avec le gros chrono.

### 1.3 Fin de séance (la feuille « Bien lu »)

Appui sur « Terminer »: `SessionEndSheet` (`Sheet snap="half"`), tous les champs préremplis:
- Durée (stepper -5/-1/+1/+5 min, valeur éditable, 16 px).
- Livre (modifiable, « Lecture libre » possible).
- Page de fin (`ProgressStepper` mobile.md): préremplie avec `currentPage` actuelle du livre; si le minuteur a un `startPage`, on affiche « +N pages ». Facultatif: laisser vide ne change rien.
- « Chapitres terminés » (si N défini): puces des chapitres non lus à partir du premier, facultatif, multi-sélection (`aria-pressed`).
- « Terminer le livre » (case, si page de fin >= `pageCount` ou tous les chapitres lus): passe le statut à « lu ».
- Bouton principal « Enregistrer ma séance » (48 px). Lien discret « Ne pas enregistrer ».
- Résultat (toast `role="status"` dans la feuille puis fermeture après 1,5 s ou action): « 42 min enregistrées. +46 XP. Série: 5 jours. » (les mentions XP et série n'apparaissent que si la gamification est activée, 4.9).

Annulation: bouton « Annuler la séance » sur le minuteur (confirmation dans une `Sheet`), efface la clé. Une séance de moins de 60 s est proposée à l'abandon (« Trop court pour être enregistrée »).

### 1.4 Saisie manuelle après coup

`ManualSessionSheet` (depuis la carte « Aujourd'hui »: lien « + Ajouter une séance »; depuis la fiche: bouton dans le menu ⋯):
- Champs: livre (sélecteur des lectures en cours en premier + recherche dans la bibliothèque + « Lecture libre »), jour (« Aujourd'hui » / « Hier » / date, `input type=date`, max = aujourd'hui), heure de début (défaut: maintenant moins la durée), durée (stepper, puces rapides 15 / 30 / 45 / 60 / 90 min), pages (de, à) facultatives.
- Règles: pas de séance dans le futur (début > maintenant + 5 min refusé: « Cette séance n'a pas encore eu lieu. »); durée 1..`MAX_SESSION_SECONDS`; plus de 7 jours dans le passé: acceptée pour les STATS mais 0 XP et exclue du classement (4.4, 5.6).
- Chevauchement: voir 1.6 (rognage automatique, jamais de perte sèche).

### 1.5 Estimation depuis les pages et les chapitres

- Déclencheur: après un `setProgress` (curseur, ±pages) qui AVANCE la page de `Δ >= 5` pages ET sans séance enregistrée dans les 30 dernières minutes pour ce livre, une puce discrète apparaît sous le curseur: « Ajouter la séance ? ~25 min estimées » (un appui l'enregistre en `source: "estimate"`, un autre la modifie). La puce n'est jamais un modal et disparaît d'elle-même (3 min, ou au prochain changement de page).
- Pas de création automatique silencieuse: l'utilisateur choisit toujours (évite le gonflement artificiel).
- Formule (pure, `estimateSeconds(pages, pagesPerHour)`): `round(pages / pagesPerHour * 3600)`, arrondi à la minute supérieure, plafonné à `MAX_SESSION_SECONDS`.
- Vitesse: `DEFAULT_PAGES_PER_HOUR = 40`. Vitesse PERSONNELLE: médiane des (pages / heures) des séances `timer` de l'utilisateur ayant `pages >= 5` ET `durée >= 10 min`, à partir de 5 séances; bornée à [10, 150] pages/h. Stockée en cache dans `GameProfile.pagesPerHour` (recalculée en fin de séance `timer`), modifiable à la main dans Réglages (« Ma vitesse de lecture »).
- Chapitres: pas de formule de temps à partir des chapitres (trop variable). Les chapitres alimentent seulement XP et badges.
- Les séances `estimate` sont affichées avec une trame hachée et la mention « estimée » (pas seulement la couleur) dans les stats.

### 1.6 Modèle de données (séances) et règles de cohérence

Constantes (src/lib/readingTime.ts):

```
MIN_SESSION_SECONDS = 60            // en dessous: refusé
MAX_SESSION_SECONDS = 4 * 3600      // 14 400: une séance dure au plus 4 h
MAX_DAY_SECONDS = 16 * 3600         // total plausible par jour (toutes séances)
MAX_PAST_DAYS_FOR_XP = 7
MAX_PAGES_PER_MIN = 3               // plausibilité des pages déclarées
MAX_PAGES_PER_SESSION = 1500
```

Règles serveur (fonctions pures dans `readingTime.ts`, testées):
1. Durée: `MIN <= durationSec <= MAX`, sinon 400 (message « Une séance dure de 1 minute à 4 heures. »). Le minuteur plafonne lui-même à 4 h et propose de couper.
2. Début: `startedAt` <= maintenant + 5 min (tolérance d'horloge); >= 2000-01-01.
3. Pages: `startPage <= endPage`, `endPage <= max(pageCount ?? 100000, 100000)`; pages déclarées `= endPage - startPage` (null si l'un manque). Pages « créditées » pour les stats et le classement: `min(déclarées, ceil(durée_min * MAX_PAGES_PER_MIN) + 2)`; au-delà, l'excédent est ignoré (une séance de 5 min à 120 pages compte 17 pages).
4. Chevauchement (`trimOverlap(candidate, existing[])`): on retire de l'intervalle candidat l'union des séances existantes de l'utilisateur; s'il reste plusieurs morceaux, on garde le plus long; si le reste dure < `MIN_SESSION_SECONDS`, la séance est refusée avec le code `overlap` et le message « Cette séance chevauche déjà du temps enregistré. ». Séance rognée: la réponse contient `trimmed: true` et la durée réelle; le client l'affiche (« Raccourcie à 38 min: du temps était déjà enregistré »). Rejouée hors ligne, même résultat grâce à `clientId` (6.2).
5. Total journalier: la somme du temps d'un jour (après découpe à minuit) est plafonnée à `MAX_DAY_SECONDS` pour les agrégats (le surplus est ignoré, dernier ajouté en premier).
6. Fuseau: tous les jours « locaux » sont calculés en `Europe/Paris` (réutilise `GOAL_TIMEZONE`; la future option « fuseau de l'utilisateur » est hors périmètre, mais toutes les fonctions prennent `tz` en paramètre avec ce défaut, comme goals.ts). Le jour d'une séance = jour local de `startedAt` (champ `localDay`); le temps d'une séance qui franchit minuit est RÉPARTI sur les deux jours par `splitByDay` pour les agrégats (la ligne séance reste unique).
7. Une séance n'est ni modifiée ni supprimée hors ligne (comme les notes): création seulement dans la file.
8. Lecture libre (`bookId` null): comptée en temps, en séries, en défis de temps; non comptée en pages ni en chapitres.

```prisma
// Une séance de lecture = un intervalle de temps. Idempotente par clientId.
model ReadingSession {
  id          String   @id @default(cuid())
  userId      String
  bookId      String?              // null = lecture libre
  clientId    String?  @unique     // généré sur l'appareil: la file hors ligne rejouée ne double rien
  startedAt   DateTime
  durationSec Int                  // 60..14400, après rognage
  localDay    String               // "YYYY-MM-DD" en Europe/Paris, jour de startedAt
  source      String               // timer | manual | estimate
  startPage   Int?
  endPage     Int?
  pages       Int?                 // déclarées = endPage - startPage (>= 0)
  chapters    Int?                 // nombre de chapitres cochés à la fin de séance
  createdAt   DateTime @default(now())
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book        Book?    @relation(fields: [bookId], references: [id], onDelete: SetNull)

  @@index([userId, startedAt])
  @@index([userId, localDay])
  @@index([userId, bookId])
}

// Agrégat PAR JOUR, recalculable à tout moment à partir des séances (jamais une source de vérité).
model ReadingDay {
  id           String @id @default(cuid())
  userId       String
  localDay     String // "YYYY-MM-DD"
  seconds      Int    @default(0)  // temps total affiché (timer + manual + estimate), plafonné à 16 h
  rankSeconds  Int    @default(0)  // temps retenu pour le classement (timer + manual récent, plafonné: 5.6)
  pages        Int    @default(0)  // pages créditées (plausibles)
  chapters     Int    @default(0)  // chapitres marqués lus ce jour (ChapterRead.readAt local)
  booksFinished Int   @default(0)  // livres terminés ce jour (finishedAt local)
  sessions     Int    @default(0)
  updatedAt    DateTime @updatedAt
  user         User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, localDay])
  @@index([localDay, userId])
}

// Réglages et caches de gamification (une ligne par utilisateur, créée à la demande).
model GameProfile {
  id            String   @id @default(cuid())
  userId        String   @unique
  enabled       Boolean  @default(true)   // « Masquer la gamification » = false (4.9)
  dailyGoalMin  Int?                      // objectif quotidien en minutes (null = aucun), 5..600
  pagesPerHour  Int?                      // vitesse personnelle mesurée ou saisie (10..150)
  keepAwake     Boolean  @default(false)
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}
```

Relations à ajouter: `User { sessions ReadingSession[]; readingDays ReadingDay[]; gameProfile GameProfile? }` et `Book { sessions ReadingSession[] }`. Les colonnes XP/classement de `GameProfile` arrivent aux lots 3 et 4 (ALTER additifs, jamais de réécriture de table).

Migration SQLite du lot 1: `prisma/migrations/20261207100000_reading_sessions/migration.sql` (à générer par `prisma migrate dev --create-only`, jamais lancée pendant la rédaction; arrêter le serveur de dev avant `generate`, comme pour les chapitres):

```sql
CREATE TABLE "ReadingSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT,
    "clientId" TEXT,
    "startedAt" DATETIME NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "localDay" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "startPage" INTEGER,
    "endPage" INTEGER,
    "pages" INTEGER,
    "chapters" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReadingSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReadingSession_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE "ReadingDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "localDay" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "rankSeconds" INTEGER NOT NULL DEFAULT 0,
    "pages" INTEGER NOT NULL DEFAULT 0,
    "chapters" INTEGER NOT NULL DEFAULT 0,
    "booksFinished" INTEGER NOT NULL DEFAULT 0,
    "sessions" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReadingDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "GameProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "dailyGoalMin" INTEGER,
    "pagesPerHour" INTEGER,
    "keepAwake" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GameProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReadingSession_clientId_key" ON "ReadingSession"("clientId");
CREATE INDEX "ReadingSession_userId_startedAt_idx" ON "ReadingSession"("userId", "startedAt");
CREATE INDEX "ReadingSession_userId_localDay_idx" ON "ReadingSession"("userId", "localDay");
CREATE INDEX "ReadingSession_userId_bookId_idx" ON "ReadingSession"("userId", "bookId");
CREATE UNIQUE INDEX "ReadingDay_userId_localDay_key" ON "ReadingDay"("userId", "localDay");
CREATE INDEX "ReadingDay_localDay_userId_idx" ON "ReadingDay"("localDay", "userId");
CREATE UNIQUE INDEX "GameProfile_userId_key" ON "GameProfile"("userId");
```

### 1.7 Agrégats jour / semaine / mois

Source de vérité: `ReadingSession` (+ `ChapterRead`, `ReadingProgress.finishedAt` pour chapitres et livres). `ReadingDay` est un cache recalculable: `recomputeDay(userId, localDay, client)` relit les séances dont l'intervalle touche ce jour (`startedAt` entre `jour - 1 jour` et `jour + 1 jour`), applique `splitByDay`, plafonne, et fait un `upsert` sur `userId_localDay` (idempotent: rejouer ne change rien). Appelé APRÈS chaque création/suppression/modification de séance, de `ChapterRead` ou de fin de livre, pour les jours concernés (au plus 2 pour une séance qui franchit minuit). Commande de réparation `rebuildReadingDays(userId)` (utilisée si une règle change).

Lecture:
- Jour/semaine/mois/année: `SELECT localDay, seconds, pages, chapters, booksFinished FROM ReadingDay WHERE userId = ? AND localDay BETWEEN ? AND ?` (index `[userId, localDay]`), puis agrégation JS (`sumDays`) en fonctions pures. Une année = 366 lignes au plus: trivial.
- Les bornes de période sont des CLÉS de jour (chaînes `YYYY-MM-DD`) calculées par `periodRange` (1.8); les chaînes se comparent lexicographiquement: pas de problème d'heure d'été dans les requêtes.
- Pas de `GROUP BY` SQL nécessaire pour un seul utilisateur; pour le classement, voir 5.4.

### 1.8 Périodes (fonctions pures, `src/lib/periods.ts`)

- `localDayKey(date: Date, tz = GOAL_TIMEZONE): string` (« 2026-12-06 », via `Intl.DateTimeFormat("en-CA")` comme `parts` de goals.ts; extraire `parts` de goals.ts dans periods.ts et l'importer depuis goals.ts SANS changer son comportement).
- `nextLocalMidnight(date, tz): Date` (instant du prochain minuit local; gère les jours de 23 h et 25 h).
- `splitByDay(start: Date, durationSec: number, tz): { day: string; seconds: number }[]`.
- `addDays(dayKey, n)`, `diffDays(a, b)` (sur des clés, via `Date.UTC`: pas d'heure d'été), `weekdayIso(dayKey)` (1 = lundi .. 7 = dimanche).
- `periodRange(kind: "day" | "week" | "month" | "year", anchor: string): { start: string; end: string; days: number }` (end INCLUS). Semaine ISO: lundi au dimanche.
- `isoWeek(dayKey): { year: number; week: number }` (semaine 1 = celle qui contient le premier jeudi).
- `periodLabel(kind, anchor)` (« Semaine 49 · 30 nov. au 6 déc. », « Décembre 2026 »).

### 1.9 Séries (streaks) sans culpabilité

Un « jour de lecture » = jour local où `ReadingDay.seconds >= STREAK_MIN_SECONDS (300, soit 5 min)` OU `pages >= 5` OU un chapitre lu OU un livre terminé. Seuil volontairement bas.

Règles (`computeStreak(days: string[], today: string, opts)`, pure):
- Jours de grâce: chaque jour manqué isolé est « rattrapé » (la série continue) à condition qu'aucun jour de grâce n'ait été utilisé dans les 7 jours précédents (1 jour de repos par semaine glissante). Deux jours manqués d'affilée interrompent la série.
- Le nombre affiché compte les JOURS LUS de la série (les jours de repos ne sont pas ajoutés): « 12 jours de lecture » avec la mention discrète « dont 1 jour de repos utilisé » si pertinent.
- Aujourd'hui sans lecture ne casse rien: la série vivante court jusqu'à hier (ou avant-hier si la grâce est disponible). Pas de message « il te reste 3 h pour sauver ta série ».
- Série interrompue: on n'affiche ni « perdue » ni zéro rouge. Texte: « Nouvelle série à démarrer. Ta meilleure: 23 jours. » (`best` toujours conservé).
- Retour: `{ current, best, restUsed: number, lastReadDay: string | null, alive: boolean }`.
- Calcul à la volée (jamais stocké): au plus 366 lignes `ReadingDay`; pour `best` « depuis toujours », lecture de toutes les lignes `ReadingDay` de l'utilisateur dont `seconds >= 300 ou ...` (quelques centaines à milliers), calcul en JS en O(n).

### 1.10 Statistiques simples

Page « Progrès » (7.4), onglet Stats, `Segmented` Jour | Semaine | Mois | Année, navigation précédent/suivant (boutons 44 px, libellé de période):
- Chiffres clés (cartes): temps total, moyenne par jour lu, pages, chapitres, livres terminés, séance la plus longue, série actuelle/meilleure. Chaque carte: libellé + valeur + (variation par rapport à la période précédente, texte neutre « +1 h 10 vs semaine dernière », jamais en rouge).
- Graphique en barres CSS/SVG (aucune bibliothèque): 7 barres (Semaine), jours du mois en grille calendrier (Mois), 12 barres (Année), 24 créneaux inutiles (pas d'heure du jour en v1).
- Livres de la période: rangée de couvertures terminées + temps par livre (top 3 par `ReadingSession` groupées par `bookId`).
- Répartition par source: « dont X min estimées » en texte si > 0.

## 2. Défis

### 2.1 Types

| Type (`metric`) | Cible (`target`) | Unité | Période possible | Progression |
|---|---|---|---|---|
| `books` | nombre | livres | semaine, mois, trimestre, année, perso | livres dont `finishedAt` local est dans la période et l'étagère « lu » (même règle que `countReadInYear`) |
| `minutes` | minutes | min | jour, semaine, mois, perso | `sum(ReadingDay.seconds) / 60` |
| `pages` | pages | pages | semaine, mois, perso | `sum(ReadingDay.pages)` |
| `dayswithmin` | jours (+ `dailyMin` min/jour) | jours | semaine, mois, perso | nombre de jours où `seconds >= dailyMin * 60` (ex.: 20 min, 5 jours cette semaine) |
| `streak` | jours | jours | perso, mois | plus longue suite de jours de lecture DANS la période (la grâce 1.9 s'applique) |
| `chapters` | nombre | chapitres | semaine, mois, perso | `sum(ReadingDay.chapters)` |

- L'objectif annuel existant (`ReadingGoal`) est une espèce de défi `books`/année: il reste dans sa table. La page Défis l'affiche comme première ligne « Objectif {année} » (virtuelle, non stockée dans `Challenge`), avec le composant et les calculs existants. Aucune migration, aucune modification de `goals.ts` (voir 2.6).
- Défi quotidien implicite: `GameProfile.dailyGoalMin` (« objectif du jour ») affiché en anneau sur la carte « Aujourd'hui »; ce n'est pas une ligne `Challenge` (pas d'historique par jour, juste l'état du jour). Les jours atteints se voient dans le calendrier du mois.
- Défis entre amis: même modèle avec `scope = "friends"` (lot 4, 2.5).

### 2.2 Modèle

```prisma
model Challenge {
  id         String   @id @default(cuid())
  ownerId    String
  title      String               // 1..80, par défaut généré (« 3 h de lecture cette semaine »)
  metric     String               // books | minutes | pages | dayswithmin | streak | chapters
  target     Int                  // 1..100000 (bornes par métrique, 2.3)
  dailyMin   Int?                 // seulement pour dayswithmin (5..600)
  periodKind String               // day | week | month | year | custom
  startDay   String               // "YYYY-MM-DD" inclus (Europe/Paris)
  endDay     String               // inclus
  scope      String   @default("personal") // personal | friends
  doneAt     DateTime?            // premier instant où la cible est atteinte (figé)
  archivedAt DateTime?
  createdAt  DateTime @default(now())
  owner      User     @relation("ChallengeOwner", fields: [ownerId], references: [id], onDelete: Cascade)
  members    ChallengeMember[]

  @@index([ownerId, endDay])
}

// Participation: une ligne pour le créateur (accepted) et une par ami invité (lot 4).
model ChallengeMember {
  id          String   @id @default(cuid())
  challengeId String
  userId      String
  status      String   @default("accepted") // invited | accepted | declined | left
  doneAt      DateTime?
  joinedAt    DateTime @default(now())
  challenge   Challenge @relation(fields: [challengeId], references: [id], onDelete: Cascade)
  user        User      @relation("ChallengeMemberUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([challengeId, userId])
  @@index([userId, status])
}
```

Relations: `User { ownedChallenges Challenge[] @relation("ChallengeOwner"); challengeMemberships ChallengeMember[] @relation("ChallengeMemberUser") }`. Défi personnel: le créateur a quand même une ligne `ChallengeMember` (même code pour les deux portées); `doneAt` du défi n'est utile qu'en solo.

### 2.3 États, progression, historique

- Progression: `computeChallengeProgress(challenge, value, now)` pure, dans `src/lib/challenges.ts`, qui RÉUTILISE la mécanique de `goals.ts`: pour ne pas dupliquer, extraire de `computeGoalProgress` deux petites fonctions pures exportées par `goals.ts` sans changer son comportement ni ses tests: `percentOf(read, target) = Math.floor(read/target*100)` (non plafonné) et `barPercent`. `computeGoalProgress` les appelle. La sortie reprend les mêmes champs (`percent`, `barPercent`, `remaining`, `reached`, `period`, `paceDelta`) pour que `GoalBar` s'affiche sans changement; `paceDelta` pour un défi = `valeur - round(target * jours_écoulés / jours_totaux)` (jamais présenté comme un retard dramatique, voir 2.7).
- États (`challengeState`, pure): `upcoming` (début futur), `active`, `succeeded` (cible atteinte; `doneAt` figé à la première atteinte, la valeur peut ensuite continuer à monter), `missed` (période terminée sans atteindre la cible). L'état `missed` s'affiche « Pas cette fois » avec un bouton « Réessayer » (recrée le même défi sur la période suivante). Le mot « raté » n'apparaît jamais dans l'interface.
- `succeeded` est détecté à l'écriture (fin de séance, fin de livre) ET à la lecture (idempotent: si `value >= target` et `doneAt` null, on le pose). Un défi réussi reste réussi même si une séance est supprimée ensuite (le `doneAt` est conservé, pas de perte punitive).
- Historique: page « Défis » = Actifs / Terminés (réussis et « pas cette fois »), 20 par page. Archivage manuel (`archivedAt`). Suppression d'un défi (en ligne) supprime aussi ses lignes membres.
- Limite: 10 défis actifs par utilisateur (plus: message « Termine ou archive un défi avant d'en créer un »), avertissement doux à partir de 3 (« 3 défis en même temps, c'est déjà beaucoup »).
- Bornes: `books` 1..365, `minutes` 5..44640 (jour: 5..960), `pages` 10..100000, `dayswithmin` jours 1..366 et `dailyMin` 5..600, `streak` 2..366, `chapters` 1..5000; `endDay >= startDay`, durée <= 366 jours; `startDay` >= aujourd'hui - 1 jour (pas de défi rétroactif de masse; un défi créé en cours de période compte les jours depuis `startDay`, donc la progression antérieure compte: pas besoin de « rejoindre à zéro »).

### 2.4 Création rapide et défis suggérés

`ChallengeSheet` (`Sheet snap="half"`): d'abord des CARTES DE SUGGESTION (un appui = prêt, bouton « Lancer » 48 px), puis « Créer le mien ». Suggestions par défaut (périodes calculées sur la période en cours; si on est dans les 2 derniers jours de la semaine, la suggestion « semaine » vise la suivante):

1. « 10 minutes par jour » — `dayswithmin`, 5 jours sur 7, `dailyMin` 10, semaine. (cible douce)
2. « 3 heures cette semaine » — `minutes` 180, semaine.
3. « 12 heures ce mois-ci » — `minutes` 720, mois.
4. « Un livre ce mois-ci » — `books` 1, mois.
5. « Série de 7 jours » — `streak` 7, perso 14 jours.
6. « 100 pages cette semaine » — `pages` 100, semaine.
7. « Un chapitre par jour » — `chapters` 7, semaine.

Formulaire « Créer le mien »: métrique (`Segmented`, 6 puces), cible (stepper + champ 16 px, valeurs rapides), période (Cette semaine / Ce mois-ci / Cette année / Dates précises), titre automatique modifiable. En 3 appuis pour une suggestion, 6 pour un défi personnalisé.

### 2.5 Défis entre amis (lot 4, « à raccorder » au social)

- `scope = "friends"`: le créateur invite des amis (liste fournie par le social, 9.2). Chaque invité reçoit une `ChallengeMember(status = "invited")`; il accepte/refuse dans « Défis » ou depuis le fil d'actualité du social (« à raccorder »: l'événement « Défi reçu » est publié par le social, ce lot n'affiche que sa propre liste).
- Modèle par défaut: chacun joue SON défi (même cible, même période), tous peuvent réussir (pas de perdant structurel: « défi commun »). Un mini-classement des membres (5.1) s'affiche sur le défi, par progression en %.
- Seuls les participants ayant accepté voient la progression des autres, et seulement les métriques que chacun a choisi de partager (`showTimes` pour `minutes`/`dayswithmin`, 5.3); sinon la ligne affiche « Progression masquée » mais l'état « réussi » reste visible.
- Un ami qui se retire (`left`) disparaît du défi, le défi continue.
- Au plus 10 participants par défi en v1.

### 2.6 Raccord avec l'objectif annuel (ne pas casser)

- Aucun changement de `ReadingGoal`, `goalsDb.ts`, `ReadingGoalCard`, `GoalBar`, ni des routes existantes. Les tests de `goals.test.ts` restent verts inchangés (extraction de `percentOf` / `parts` sans changement de comportement; vérifier par la suite de tests existante AVANT toute modification).
- Un nouveau composant `ChallengeCard` réutilise `GoalBar` (barre + `aria-valuenow`) via ses props existantes; si `GoalBar` n'accepte pas `percent`/`barPercent` directement, l'adapter par une prop optionnelle sans toucher au comportement par défaut.
- Dans la page Défis, la ligne « Objectif {année} » appelle `getGoalProgress` (goalsDb) et renvoie vers l'éditeur existant.

### 2.7 Ton et garde-fous des défis

- Aucun texte de reproche. Textes neutres ou encourageants: « 20 min de plus pour y arriver », « Dans les temps », « Un peu en avance » (variantes de `paceLabel`, avec « un peu en retard » remplacé par « il reste 40 min pour y arriver » sans couleur danger).
- `text-danger` interdit pour l'état `missed` et pour le retard; `text-muted` à la place.
- Un défi `missed` ne retire jamais d'XP ni de badge.

## 3. Gamification: XP, niveaux, badges, cosmétiques

### 3.1 Principe

- L'XP est un REGISTRE d'événements (`XpEvent`), une ligne par action récompensée, avec une clé unique d'idempotence. Le total et le niveau en découlent. Le barème est versionné (`RULES_VERSION`) et l'XP peut être RECALCULÉ depuis les sources (séances, chapitres lus, fins de livre, avis, notes, défis) quand le barème change (3.7).
- Barème transparent: une page « Comment gagner de l'XP » dans Réglages et dans la feuille de niveau; chaque événement porte un libellé lisible (« Séance de 42 min: +42 XP »).
- Calculé à la volée: niveau et titre (fonction de l'XP total), progression vers le niveau suivant, séries, état des défis, badges « à progression » (compteurs). Stocké: `XpEvent` (registre), `UserBadge` (date d'obtention), `GameProfile.totalXp` / `levelSeen` (caches recalculables), `ReadingDay` (cache).

### 3.2 Barème (v1, `RULES_VERSION = 1`)

| Source | `kind` | XP | Plafond | Clé d'idempotence (`refKey`) |
|---|---|---|---|---|
| Temps de séance `timer` ou `manual` récent | `time` | 1 XP par minute pleine | 120 XP/jour | `session:<sessionId>` |
| Temps de séance `estimate` | `time` | 0,5 XP par minute (arrondi bas) | inclus dans les 120/jour | `session:<sessionId>` |
| Pages nouvelles (au-delà du plus haut point déjà crédité pour le livre) | `pages` | 1 XP par 5 pages | 40 XP/jour | `session:<sessionId>` (dans la même ligne, champ `meta`) ou `pages:<sessionId>` |
| Chapitre lu (première fois pour ce livre et ce chapitre) | `chapter` | 5 XP | 50 XP/jour (10 chapitres) | `chapter:<bookId>:<n>` |
| Livre terminé (statut « lu », première fois pour ce livre, `finishedAt` dans les 7 derniers jours) | `finish` | 50 + min(50, floor(pageCount / 10)) | 3 livres/jour | `finish:<bookId>` |
| Avis publié (>= 140 caractères, première fois pour ce livre) | `review` | 10 | 1 par livre | `review:<bookId>` |
| Note de lecture (>= 20 caractères) | `note` | 2 | 10 XP/jour | `note:<noteId>` |
| Défi réussi (personnel ou entre amis) | `challenge` | 25 (30 si entre amis) | 3 défis/jour | `challenge:<challengeId>:<userId>` |
| Badge obtenu | `badge` | 10 (palier bas), 25 (milieu), 50 (haut), voir 3.5 | hors plafond | `badge:<code>` |
| Bienvenue: bibliothèque déjà lue importée | `legacy` | 5 XP par livre « lu » existant, max 300 | une seule fois | `legacy:v1` |

Plafond global journalier pour `time + pages + chapter + note`: 200 XP/jour. `finish`, `review`, `challenge`, `badge`, `legacy` sont hors de ce plafond mais ont leurs limites propres (tableau). Un événement plafonné est enregistré avec `xp` réduit (éventuellement 0) et `rawXp` plein: la transparence montre « +0 XP (plafond du jour atteint) ». Jamais de message accusateur.

Ordre de grandeur: 45 min de lecture par jour ≈ 45 + 9 = 54 XP/jour ≈ 19 700 XP/an ≈ niveau 22. 2 h par jour sont plafonnées à ≈ 150 XP/jour.

### 3.3 Anti-triche bête

- Séance < 60 s ou > 4 h: refusée (1.6). Pages au-delà de 3 pages/minute (+2): ignorées. Chevauchements rognés. Séances futures refusées.
- Pas d'XP de temps pour une séance saisie plus de 7 jours après son jour (`MAX_PAST_DAYS_FOR_XP`): on évite de gonfler son niveau en saisissant tout un historique d'un coup; les stats, elles, restent justes.
- Pas d'XP en double pour les mêmes pages: `newPagesBeyond(startPage, endPage, highWater)` ne crédite que les pages au-dessus du plus haut point DÉJÀ crédité pour ce livre (`highWater` = plus grand `endPage` des séances précédentes du livre, par ordre de `startedAt`). Relire un livre ne rapporte donc que du temps.
- Pas d'XP en double pour un chapitre (clé `chapter:<bookId>:<n>`): cocher, décocher, recocher ne rapporte qu'une fois.
- `finish`: seulement quand l'événement vient d'une ACTION dans l'appli (route `/api/library` action `status: "read"`), jamais de la synchro/import Goodreads (le livre importé compte pour `legacy` une seule fois et pour les badges de compteurs, pas pour l'XP de fin). `finishedAt` > 7 jours dans le passé: 0 XP. Au plus 3 fins de livre par jour.
- Avis: au moins 140 caractères et une seule fois par livre; modifier l'avis ne rapporte rien.
- Un livre sans `pageCount` ne donne que 50 XP de fin.
- Aucun XP pour un export/import, ni pour un passage d'un statut à l'autre sans fin de livre.
- Tout cela est du « pas bêtement »: l'application est privée/entre amis; on empêche l'abus évident, pas la triche déterminée (qui ne gagne que de l'XP, jamais d'argent).

### 3.4 Niveaux et titres

Courbe: XP cumulé pour ATTEINDRE le niveau n (n >= 1): `cumXp(n) = 40 * k² + 60 * k` avec `k = n - 1` (arrondi entier). Niveau 1: 0, niveau 2: 100, niveau 3: 280, niveau 5: 880, niveau 10: 3 780, niveau 20: 15 580, niveau 30: 35 380, niveau 50: 98 980, niveau 60: 142 764. `levelFromXp(xp)` = plus grand n tel que `cumXp(n) <= xp` (boucle bornée, pas de formule fermée fragile). Pas de niveau maximum: après 60 le titre reste « Boss des livres » et le numéro continue.

Titres littéraires (`titleForLevel(level)`, aussi un titre « choisi » parmi ceux débloqués, `GameProfile.titleCode`):

| Niveaux | Titre | Code |
|---|---|---|
| 1 à 4 | Feuilleteur | `feuilleteur` |
| 5 à 9 | Marque-page | `marque-page` |
| 10 à 14 | Rat de bibliothèque | `rat` |
| 15 à 19 | Bibliophile | `bibliophile` |
| 20 à 29 | Érudit | `erudit` |
| 30 à 39 | Maître des chapitres | `maitre` |
| 40 à 49 | Archiviste | `archiviste` |
| 50 à 59 | Grand Bibliothécaire | `grand-biblio` |
| 60 et plus | Boss des livres | `boss` |

Affichage: « Niveau 12 · Rat de bibliothèque », barre vers le niveau suivant (`GoalBar` ou `<progress>` stylé, `role="progressbar"`, `aria-valuenow`), texte « 340 XP avant le niveau 13 ». Le niveau ne baisse jamais à l'écran: affichage `max(niveau calculé, GameProfile.levelSeen)` (si un recalcul ou le plafond d'un jour tardif réduit l'XP, on ne retire pas de niveau; le prochain gain rattrape).

### 3.5 Badges (succès)

Un badge = un code, une condition évaluée après les événements pertinents (`evaluateBadges(stats)` pure sur un objet de compteurs, puis insertion idempotente). Table `UserBadge` unique par `(userId, code)`; la date d'obtention est conservée; l'XP du badge est un `XpEvent` `badge:<code>`.

| Code | Nom | Condition | Compteur source | XP |
|---|---|---|---|---|
| `first-session` | Première page | 1 séance enregistrée | `ReadingSession` | 10 |
| `time-10h` | Dix heures | 10 h cumulées | `sum(ReadingDay.seconds)` | 10 |
| `time-50h` | Cinquante heures | 50 h | idem | 25 |
| `time-100h` | Centenaire | 100 h | idem | 25 |
| `time-500h` | Gouffre de papier | 500 h | idem | 50 |
| `long-session` | Longue séance | une séance >= 2 h (`timer`) | séance | 10 |
| `streak-7` | Sept jours | série >= 7 jours de lecture | `computeStreak` | 25 |
| `streak-30` | Trente jours | série >= 30 | idem | 50 |
| `streak-100` | Cent jours | série >= 100 | idem | 50 |
| `first-book` | Premier livre | 1 livre terminé | étagère « lu » | 10 |
| `books-10` | Dix livres | 10 livres lus | idem | 25 |
| `books-50` | Cinquante livres | 50 | idem | 25 |
| `books-100` | Cent livres | 100 | idem | 50 |
| `chapters-100` | Cent chapitres | 100 `ChapterRead` | `ChapterRead` | 25 |
| `first-review` | Critique | 1 avis publié (>= 140 caractères) | `Review` | 10 |
| `reviews-10` | Plume | 10 avis | idem | 25 |
| `first-note` | Marginalia | 1 note de lecture | `ReadingNote` | 10 |
| `genres-3` | Explorateur | 3 genres différents parmi les livres terminés | genres des livres (R6) | 25 |
| `challenge-1` | Défi relevé | 1 défi réussi | `Challenge.doneAt` | 10 |
| `friends-challenge` | Esprit d'équipe | 1 défi entre amis réussi | idem | 25 |
| `daily-goal-7` | Régularité | objectif quotidien atteint 7 jours dans une même semaine ISO | `ReadingDay` | 25 |

Les livres importés de Goodreads comptent dans les badges de compteurs (livres, genres), mais PAS dans l'XP de fin de livre (3.3). Badges « secrets » (non listés avant obtention) hors périmètre v1. Aucun badge de rapidité ni de « lire à telle heure » (pression, bruit).

Galerie dans le profil: grille de pastilles 64 px; obtenu = icône + nom + date; non obtenu = contour `border-border` + `text-muted` + condition en clair + progression « 63/100 » (calculée à la volée). Les icônes sont des SVG inline monochromes `currentColor`.

### 3.6 Récompenses cosmétiques simples

- Cadres de profil (`GameProfile.frame`): variantes de bordure pure CSS (aucune image): `frame-1` (trait fin `border-border`), `frame-2` (`ring-2 ring-accent`), `frame-3` (double trait `border-double border-4 border-accent`), `frame-4` (`ring-4 ring-accent ring-offset-2`), `frame-5` (idem + coins arrondis marqués). Déblocage par niveau: 1, 5, 10, 20, 40. L'utilisateur choisit le cadre actif parmi les débloqués (Réglages > Profil).
- Titres: tous les titres des niveaux atteints sont sélectionnables (par défaut le plus haut).
- Thèmes d'accent: DÉJÀ existants, pas de verrouillage (aucun utilisateur ne doit perdre un réglage). Pas de récompense payante ni de monnaie.
- Aucune récompense ne modifie la lecture ou les fonctions de l'appli.

### 3.7 Modèle, idempotence, recalcul

```prisma
model XpEvent {
  id        String   @id @default(cuid())
  userId    String
  kind      String   // time | pages | chapter | finish | review | note | challenge | badge | legacy
  refKey    String   // clé d'idempotence (3.2)
  xp        Int      // accordé (après plafond)
  rawXp     Int      // avant plafond
  localDay  String   // jour Paris de l'événement (pour les plafonds et les classements)
  rules     Int      // RULES_VERSION qui l'a calculé
  meta      String?  // JSON: libellé, minutes, pages créditées, bookId, raison du plafond
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, refKey])
  @@index([userId, localDay])
  @@index([localDay, userId])
}

model UserBadge {
  id        String   @id @default(cuid())
  userId    String
  code      String
  earnedAt  DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, code])
}
```

`GameProfile` reçoit au lot 3: `totalXp Int @default(0)` (cache = somme de `XpEvent.xp`), `levelSeen Int @default(1)`, `titleCode String?`, `frame String?`.

Idempotence:
- Écriture: chaque événement s'écrit par `upsert` sur `userId_refKey` (`create` complet, `update` met à jour `xp`/`rawXp`/`meta` si le plafond du jour change). `createMany({ skipDuplicates })` n'est pas disponible avec SQLite: utiliser `upsert` unitaire dans une transaction.
- Rejouer la file hors ligne: la séance est dédoublonnée par `clientId` (la route renvoie la séance existante, `xp` = événements existants, aucune nouvelle ligne); un chapitre est dédoublonné par `chapter:<bookId>:<n>`; un défi par `challenge:<id>:<user>`.
- Plafond quotidien et arrivée tardive: les événements d'un `localDay` sont ré-attribués dans l'ordre chronologique par `applyDailyCaps(events)` (pure) chaque fois qu'on en ajoute un pour ce jour (`rebuildXpDay`). Une séance de la veille arrivée après coup est traitée avec le jour d'origine, pas le jour d'arrivée.
- Total: `totalXp` = `sum(XpEvent.xp)` recalculé dans la même transaction (jamais incrémenté à la main, pas de dérive).
- Recalcul du barème: `rebuildXp(userId)` (script/action admin, jamais exposé au client): supprime les `XpEvent` des types recalculables (`time`, `pages`, `chapter`, `finish`, `note`, `review`) et les reconstruit en rejouant les sources dans l'ordre chronologique avec le barème courant (`RULES_VERSION` incrémentée); `badge` et `legacy` sont conservés (les badges ne se perdent pas); `challenge` reconstruit depuis `doneAt`. `totalXp` est ensuite recalculé. Un test de propriété: reconstruire deux fois donne le même total (idempotence du recalcul).

### 3.8 Animations sobres, notifications de réussite

- Fin de séance: la barre d'XP se remplit (`transition-[width] duration-500`), le chiffre « +46 XP » apparaît en fondu (opacity 0 vers 1, 200 ms). Montée de niveau: bandeau « Niveau 13 · Rat de bibliothèque » (fondu + léger agrandissement 0,98 vers 1, 250 ms). Badge: pastille qui apparaît dans la feuille avec le même fondu. AUCUN confetti, aucun son, aucune vibration par défaut.
- `prefers-reduced-motion: reduce`: la règle globale de mobile.md (3.1) coupe animations et transitions; en plus, le texte porte toute l'information (« Niveau 13 atteint »). Interrupteur « Réduire les animations » facultatif = suit le système (pas de réglage dédié).
- Notifications = messages dans l'appli seulement: toasts `role="status"` (comme `SyncManager`) à la fin d'une séance, au succès d'un défi, à l'obtention d'un badge, regroupés (au plus 1 toast, avec « +2 autres » ouvrant la feuille « Nouveautés »). Une file « Nouveautés » dans le profil (7.6) liste les 20 dernières récompenses (badges + niveaux + défis) sans pastille rouge insistante (pastille discrète `UnreadBadge` avec un point, sans nombre, tant que non vues).
- Aucune notification push ni rappel quotidien en v1 (hors périmètre; option future opt-in « Rappel doux à 20 h » désactivée par défaut).

### 3.9 Interrupteur et garde-fous (mécaniques non toxiques)

Réglages > « Lecture et progression » (nouvelle section de `settings/page.tsx`, voir 7.7):
- Interrupteur « Gamification (XP, niveaux, badges, séries) » — défaut ACTIVÉ pour tous les nouveaux comptes (choix produit assumé: c'est la demande), désactivable en un appui. Désactivé = plus d'XP/niveau/badges/série affichés nulle part, plus de toasts de récompense, plus de classement (le classement exige l'activation). Le minuteur, les stats et les défis restent disponibles (utilitaires).
- Enregistrement silencieux: tant que l'interrupteur est coupé, les événements XP continuent d'être enregistrés (sans notification) pour que la réactivation soit cohérente; une action « Effacer ma progression de jeu » (confirmation dans une `Sheet`) supprime `XpEvent`, `UserBadge` et remet `GameProfile` XP à zéro (les séances et les stats ne sont pas touchées).
- Interrupteur distinct « Participer au classement entre amis » (opt-in, 5.3), défaut DÉSACTIVÉ.
- Pas de perte punitive: l'XP ne diminue jamais à cause d'une inactivité, d'un défi manqué, d'une série interrompue. Pas de décompte « il ne te reste que X heures ».
- Pas de pression sociale cachée: on ne montre jamais « Untel t'a dépassé » en notification; le classement se consulte, il ne harcèle pas.
- Encouragement à la pause: au-delà de 3 h cumulées dans la journée, la feuille de fin de séance affiche « Pense à te reposer les yeux » (sans conséquence sur l'XP). Plafonds journaliers visibles dans la page « Comment gagner de l'XP ».
- Pas de dark patterns: aucun badge « rare », aucune loterie, aucun bonus limité dans le temps.
- Les textes évitent « vs » moralisateur; les comparaisons restent entre amis consentants.

## 4. Renvois

Dans les sections 1 et 2, « 4.4 » désigne l'anti-triche (3.3) et « 4.9 » l'interrupteur de gamification (3.9). La source normative est la section 3.

## 5. Classement

### 5.1 Principe

Classement ENTRE AMIS (jamais mondial), lié au système d'amis du social. Le même moteur sert au classement général et au mini-classement d'un défi entre amis (plage de dates + liste de membres). Consultation seulement: aucune notification de dépassement.

### 5.2 Critères et périodes

- Critères (`Segmented`): « Temps » (somme de `rankSeconds`), « Livres » (livres terminés, `booksFinished`), « Pages » (pages créditées), « XP » (somme de `XpEvent.xp` de la période; « depuis toujours » = `GameProfile.totalXp`).
- Périodes: Cette semaine (ISO, lundi à dimanche), Ce mois-ci, Cette année, Depuis toujours; navigation vers les périodes PASSÉES (semaine précédente…) en lecture, calculées à la volée (pas d'archives stockées en v1).
- Valeurs par défaut: critère « Temps », période « Cette semaine ».

### 5.3 Confidentialité

Réglages (`GameProfile`, colonnes ajoutées au lot 4):
- `leaderboardOptIn Boolean @default(false)`: tant que faux, l'utilisateur n'apparaît dans AUCUN classement et ne peut pas voir ceux des autres (réciprocité).
- `showTimes Boolean @default(false)`: autoriser à voir son temps de lecture. Faux = `showTimes` masque les critères « Temps » ET « Pages » (les pages permettraient de déduire le temps); l'utilisateur reste classable sur « Livres » et « XP ». `availableCriteria` renvoie donc `["books","xp"]` dans ce cas. Défaut proposé à l'activation: `showTimes = true` (case précochée mais visible: « Montrer mon temps de lecture à mes amis »).
- `alias String?`: pseudonyme d'affichage dans les classements (1..24 caractères, sans emoji exigé, unicité NON requise). Défaut: le pseudo du profil social (« à raccorder »), sinon `User.name`, sinon « Lecteur ». L'email n'est JAMAIS affiché ni retourné par l'API de classement.
- Visible seulement par les amis ACCEPTÉS qui ont aussi choisi d'y participer. Un ami non opt-in n'apparaît pas et sa non-participation n'est pas révélée (aucune ligne « masqué »).
- Quitter: décocher l'opt-in retire immédiatement l'utilisateur de tous les classements; ses données (séances, XP) restent privées.
- La liste exacte d'amis et le test « sont-ils amis acceptés » viennent du social (9.2); le classement ne lit jamais les séances d'un non-ami.

### 5.4 Requêtes et scalabilité (SQLite, N utilisateurs)

- Fonction `getLeaderboard(viewerId, { criterion, kind, anchor, cursor, limit })`:
  1. `ids = [viewerId, ...friendIdsOptedIn(viewerId)]` (9.2); si le viewer n'a pas l'opt-in: 403 avec `code: "optin-required"`.
  2. Par lots de 500 identifiants (`IN (...)`, limite SQLite de paramètres): une requête agrégée par critère, indexée:
     - Temps/pages/livres: `SELECT userId, SUM(rankSeconds) AS v, SUM(pages), SUM(booksFinished) FROM ReadingDay WHERE userId IN (?) AND localDay BETWEEN ? AND ? GROUP BY userId` (index `[userId, localDay]`; une semaine = 7 lignes par utilisateur).
     - XP: `SELECT userId, SUM(xp) FROM XpEvent WHERE userId IN (?) AND localDay BETWEEN ? AND ? GROUP BY userId` (index `[userId, localDay]`); « depuis toujours »: `GameProfile.totalXp`.
  3. Jointure avec l'alias et les drapeaux de confidentialité (`GameProfile`) et filtrage `leaderboardOptIn`, `showTimes`.
  4. Tri, rangs (5.5), fenêtrage (5.7).
- Coût: pour N amis, lignes lues = N × jours de la période (7, ~31, 366). À N = 100 et une année = ~36 600 lignes indexées: acceptable. « Depuis toujours » en temps utilise une colonne cache si le coût devient visible (`GameProfile.totalRankSeconds`, hors v1, option documentée).
- Cache court: mémoire du processus, `Map` clé `viewerId|criterion|kind|anchor` TTL 30 s (invalidée à l'écriture d'une séance du viewer ou d'un ami n'est pas nécessaire: 30 s de retard suffit). Les en-têtes `Cache-Control: private, max-age=15`. Pas de cache partagé entre viewers (confidentialité).
- Pagination: tri complet côté serveur puis fenêtre; au-delà de 50 participants on renvoie le top 20 + la fenêtre de ±3 autour du viewer + `cursor` (offset de rang) pour « Voir plus ». En dessous de 50: liste entière.
- Index complémentaire `[localDay, userId]` sur `ReadingDay` et `XpEvent` (déjà prévus): utile si un classement « tous les opt-in » apparaît plus tard.
- Passage à Postgres (commentaire de schema.prisma): les mêmes requêtes `GROUP BY` fonctionnent telles quelles; aucun SQL spécifique SQLite.

### 5.5 Égalités

- Rang de compétition standard: valeurs `[10, 8, 8, 5]` donnent rangs `[1, 2, 2, 4]`. Les ex æquo affichent le même rang avec la mention « ex æquo ».
- Ordre d'affichage entre ex æquo: critère secondaire (Temps: puis pages; Livres: puis temps; Pages: puis temps; XP: puis temps), puis alias en ordre alphabétique insensible à la casse; le viewer n'est PAS favorisé.
- Valeur 0 sur la période: pas de rang (« pas encore de lecture cette semaine »), listés en bas, sans numéro.

### 5.6 Anti-triche minimale du classement

- `rankSeconds` (par jour) ne retient que `timer` et `manual` (jamais `estimate`); séances `manual` > 7 jours dans le passé exclues; les séances `manual` d'un jour comptent au plus 3 h; total du jour plafonné à 12 h (`MAX_RANK_DAY_SECONDS = 43 200`); séance > 4 h refusée en amont.
- Pages: pages créditées (3.3 règle 3) uniquement.
- XP: déjà plafonné par jour (3.2).
- Livres: livres terminés par action dans l'appli (les fins de livre importées de la synchro Goodreads ne comptent pas pour le classement de la période, sinon une synchro d'un backlog gonflerait la semaine): `booksFinished` ne compte que les fins dont `finishedAt` est dans les 7 jours précédant l'écriture ET issues d'une action utilisateur.
- Pas de signalement ni de modération (entre amis); un ami peut quitter le classement à tout moment. Un participant dont une valeur est manifestement absurde (>12 h/j) est simplement plafonné.

### 5.7 Affichage mobile (voir 7.5)

Podium compact (top 3 sur une ligne: avatars/cadres + valeurs), liste sous le podium, ligne « Moi » collante en bas de l'écran au-dessus de la barre basse (`sticky bottom-[calc(var(--nav-h)+var(--safe-b))]`) toujours visible, même si l'utilisateur est loin dans la liste. Pas de défilement horizontal.

## 6. Couche serveur

### 6.1 Fichiers

- `src/lib/periods.ts` (pur, 1.8), `src/lib/readingTime.ts` (pur: constantes, `validateSession`, `trimOverlap`, `splitByDay`-usage, `creditedPages`, `estimateSeconds`, `personalPagesPerHour`, `computeStreak`, `sumDays`, `rankSecondsForDay`), `src/lib/sessions.ts` (base: `createSession`, `deleteSession`, `updateSession`, `listSessions`, `recomputeDay`, `rebuildReadingDays`, `getStats`), `src/lib/xp.ts` (pur: `cumXp`, `levelFromXp`, `titleForLevel`, `XP_RULES`, `sessionXp`, `newPagesBeyond`, `applyDailyCaps`) et `src/lib/xpDb.ts` (base: `recordSessionXp`, `recordChapterXp`, `recordFinishXp`, `recordReviewXp`, `rebuildXp`, `getGameSummary`), `src/lib/badges.ts` (pur `BADGES`, `evaluateBadges`; base `awardBadges`), `src/lib/challenges.ts` (pur) et `challengesDb.ts` (base), `src/lib/leaderboard.ts` (pur: rangs, fenêtre, disponibilité des critères) et `leaderboardDb.ts` (base).
- Schémas zod dans `src/lib/schemas.ts` (nouveaux, au même endroit que `noteInput`).
- Toutes les fonctions base prennent `client: DbClient = db` comme `goalsDb.ts` (transactions testables).

### 6.2 Routes (toutes: `auth()` -> 401 « Non connecté »; `isOtherUser(req, userId)` -> 401; corps invalide -> 400; données de `session.user.id` uniquement)

- `POST /api/sessions`: `z.object({ clientId: z.string().min(8).max(64), ref: bookRef.nullish(), startedAt: z.string().datetime(), durationSec: z.number().int().min(60).max(14400), source: z.enum(["timer","manual","estimate"]), startPage: z.number().int().min(0).max(100000).nullish(), endPage: z.number().int().min(0).max(100000).nullish(), chaptersRead: z.array(z.number().int().min(1).max(200)).max(50).optional(), finishBook: z.boolean().optional() }).refine(startPage <= endPage)`. Effets, dans une seule transaction: dédoublonnage par `clientId` (renvoie l'existante), `ensureBook(ref)` (503 si fournisseur en panne), rognage 1.6, création, `recomputeDay`, si `endPage > currentPage`: `setProgress` + `enqueueProgress` + `after(() => serverSync(userId, "push"))` comme l'action `progress` de `/api/library` (helper partagé, déjà prévu par la spec chapitres), chapitres via `setChapterRead` (mêmes règles « ne fait que monter »), `finishBook` via le chemin existant `status: "read"`, XP et badges (si fonctionnalité activée ou non: enregistrement silencieux, 3.9), défis. Réponse: `{ session, trimmed, day: ReadingDayDTO, game: { xp: [{label,xp}], totalXp, level, levelUp: boolean, badges: BadgeDTO[] }, challenges: ChallengeProgressDTO[] }` (le bloc `game` est omis quand `enabled = false`).
- `PATCH /api/sessions/[id]` (durée, début, pages, livre; mêmes validations; en ligne seulement), `DELETE /api/sessions/[id]` (idempotent: absent = 204; recalcule le jour; les XP de la séance sont retirés par `rebuildXpDay` — un badge déjà obtenu reste).
- `GET /api/stats?kind=week&anchor=2026-12-06` -> `{ range, days: ReadingDayDTO[], totals, streak, goal }` (pour naviguer entre périodes côté client; les pages serveur lisent directement `getStats`).
- `GET|POST /api/challenges`, `PATCH|DELETE /api/challenges/[id]` (archiver/supprimer; seul le propriétaire), `POST /api/challenges/[id]/respond` (`{ accept: boolean }`, lot 4).
- `GET /api/game/summary` -> `{ totalXp, level, title, next, badges, recentEvents, frame }`; `PUT /api/game/settings` -> `{ enabled?, dailyGoalMin?, pagesPerHour?, keepAwake?, frame?, titleCode?, leaderboardOptIn?, showTimes?, alias? }` (zod `.strict()`; `alias` 1..24 sans retours à la ligne).
- `GET /api/leaderboard?criterion=time&kind=week&anchor=...&cursor=...` -> `{ me: Row | null, rows: Row[], nextCursor }`; 403 `optin-required`, 404 si pas d'amis (`rows` vide, message côté UI).
- `POST /api/game/reset` (efface XP/badges, confirmation côté client).
- Pas de route pour recalculer l'XP: `rebuildXp` est un script de maintenance (`scripts/rebuild-xp.ts`, hors périmètre de l'API).

### 6.3 Droits

Chaque requête filtre sur `userId = session.user.id`. Le classement et les défis entre amis lisent d'autres utilisateurs UNIQUEMENT via la liste d'amis acceptés fournie par le social ET après vérification de l'opt-in; aucune requête ne retourne `email`, `passwordHash` ni l'identifiant interne d'un tiers non ami. Les identifiants de tiers renvoyés au client sont ceux du profil social (« à raccorder »; à défaut un identifiant opaque dérivé, jamais `User.id` brut si le social définit un identifiant public).

### 6.4 Intégration à l'existant (points d'insertion minimaux)

- `/api/library` action `status: "read"` (action utilisateur) -> `recordFinishXp(userId, bookId)` + `recomputeDay` (booksFinished). Action de synchro/import: aucun appel XP de fin (3.3).
- `setChapterRead` (route `/api/chapters/read`): après un marquage `read`, `recordChapterXp` + `recomputeDay`.
- `ReviewEditor` (route avis) : `recordReviewXp` si contenu >= 140 caractères.
- `createNote`: `recordNoteXp` si >= 20 caractères.
- Tous ces appels sont non bloquants (`after(...)` de Next si pas besoin de la réponse; sinon dans la transaction); une erreur XP ne doit JAMAIS faire échouer l'action de lecture (try/catch + journal).

### 6.5 Hors ligne

- `QueueItem.kind: "session"`, `id = clientId` de la séance (un élément par séance), `payload` = corps validé de `POST /api/sessions`. `offlineClient.send()`: `session` -> `POST /api/sessions`; `saveSession(payload)` avec le même schéma que `saveNote` (hors ligne, 5xx, 401, 408, 429 -> file; 4xx -> erreur visible). Le 409/422 `overlap` après rejeu est une erreur permanente: l'élément est retiré avec un toast « Une séance n'a pas pu être enregistrée (chevauchement). ».
- Séance en file: la carte « Aujourd'hui » l'ajoute localement (optimiste, mention « en attente ») au temps du jour; l'XP annoncé après synchro seulement (« XP à la synchronisation »).
- Rejeu multiple: même `clientId` => même séance, mêmes `XpEvent` (3.7).
- Ordre: `flushQueue` trie par `createdAt`; le plafond quotidien de l'XP dépend de l'ordre chronologique des événements, pas de l'ordre d'arrivée (`rebuildXpDay`).
- Vérifier les consommateurs de `pendingItems()` (`SyncState`, `NotesPanel`, `SyncManager`) pour le nouveau `kind` (même risque que `chapter`).
- Le minuteur lui-même ne nécessite aucun réseau.

## 7. Interface

### 7.1 Navigation

Défaut: nouvelle destination « Progrès » (`/progres`, sous-onglets `Segmented`: Stats | Défis | Classement). Barre basse (mobile.md, 3.2): Découvrir / En cours / Mes listes / Progrès / Profil (5 onglets). Le « Fil » du social (6e) est à arbitrer avec la spec social: par défaut il s'insère dans l'accueil ou le profil tant que la barre est à 5. Sidebar (`md:`/`lg:`): entrée « Progrès » avec icône SVG. Le classement n'apparaît dans les sous-onglets que si le social existe (amis) ET gamification activée.

### 7.2 Accueil: carte « Aujourd'hui »

Position: en tête de l'accueil, sous la recherche (mobile.md A) et AU-DESSUS du bandeau « En cours » (qui garde sa place), avec `CurrentReadings` inchangé en dessous. Fichier `src/components/TodayCard.tsx` (serveur pour les chiffres + îlot client pour le minuteur).

```
Mobile 390 px
┌──────────────────────────────────────┐
│ Aujourd'hui                  Série 5 🔥│  texte « Série 5 jours » (pas d'emoji obligatoire)
│  ◯ 24 / 30 min   anneau + texte      │  anneau SVG 56 px, valeur en texte
│  ▓▓▓▓▓▓▓▓░░  80 %                    │  si objectif quotidien défini
│                                       │
│  [ ▶ Je lis ]   [ + Ajouter une séance]│  boutons 48 px
│  Défis: 3 h cette semaine  ▓▓▓░░ 62 %  │  1 à 2 défis actifs, lien « Tous »
│  Niv. 12 · Rat de bibliothèque ━━━    │  ligne XP (si gamification active)
└──────────────────────────────────────┘
```

- Sans objectif quotidien: l'anneau est remplacé par « 24 min aujourd'hui » (pas de pression) et un lien « Fixer un objectif du jour ».
- Pendant un minuteur: la carte devient le minuteur (chrono, Pause, Terminer) + livre en cours; la pastille flottante apparaît sur les autres pages.
- Boutons: « ▶ Je lis » ouvre un choix de livre en une feuille si plusieurs lectures en cours (la plus récente présélectionnée, un appui sur « Commencer » suffit), ou démarre directement s'il n'y en a qu'une.
- Tablette (`md`): la carte occupe la colonne gauche (`md:grid-cols-[1fr_1fr]`) à côté des lectures en cours. PC (`lg`): même grille, `max-w-6xl`, carte de 420 px max.
- États: aucun livre en cours: « ▶ Je lis » propose « Lecture libre » + « Choisir un livre ». Gamification désactivée: ni série ni niveau, le reste identique.

### 7.3 Minuteur (feuille et mini-pastille)

```
TimerSheet (mobile, snap=full)         Pastille flottante (autres pages)
┌──────────────────────────────┐       ┌────────────────────────────┐
│ ‹ Fermer              Titre   │       │ ● 00:24:31  Titre   ⏸  ■   │ 48 px
│                               │       └────────────────────────────┘
│        00:24:31               │  chrono 48 px, tabular-nums,
│     (pause: « En pause »)     │  annonce aria-live="off" (pas de bavardage)
│  [ ⏸ Pause ]   [ ■ Terminer ] │  boutons 56 px
│  Page de départ: 120          │
│  ☐ Garder l'écran allumé      │
└──────────────────────────────┘
```

- Le chrono affiche heures:minutes:secondes; `aria-label` = « 24 minutes 31 secondes de lecture » mis à jour toutes les 30 s seulement; boutons étiquetés.
- Desktop: la feuille devient une boîte centrée `md:max-w-md` (comportement `Sheet`).
- Pastille: `fixed`, au-dessus de la barre basse; sur desktop dans le coin bas droit; masquée dans la feuille du minuteur et au clavier ouvert.

### 7.4 Page Progrès > Stats

```
Mobile                                  PC (lg)
┌────────────────────────────┐          ┌───────────────────────────────────────────┐
│ Progrès                    │          │ Progrès                                    │
│ (Stats)(Défis)(Classement) │          │ (Stats)(Défis)(Classement)                 │
│ (Jour)(Semaine)(Mois)(Année)│         │ (Jour)(Semaine)(Mois)(Année)  ‹ Sem. 49 › │
│ ‹  Semaine 49 · 30 nov-6 déc › │      │ ┌────────┐┌────────┐┌────────┐┌────────┐ │
│ ┌─────────┐ ┌─────────┐    │          │ │ 4 h 12 ││ 212 p. ││ 14 ch. ││ 1 livre│ │
│ │ 4 h 12  │ │ 212 p.  │    │          │ └────────┘└────────┘└────────┘└────────┘ │
│ │ +35 min │ │ 14 ch.  │    │          │ ┌─────────────────────┐ ┌───────────────┐ │
│ └─────────┘ └─────────┘    │          │ │ barres 7 jours      │ │ Livres lus     │ │
│  ┃        ┃                │          │ └─────────────────────┘ │ couvertures    │ │
│ ┃┃  ┃  ┃  ┃┃  ┃            │          │ Série 5 j · meilleure 23│                │ │
│ L  M  M  J  V  S  D        │          └───────────────────────────────────────────┘
│ 4 h 12 total, moy. 36 min/j│
│ [Voir sous forme de tableau]│
└────────────────────────────┘
```

- Graphique semaine: `div role="img" aria-label="Temps de lecture par jour, semaine 49: lundi 40 min, mardi 0 min, …"` contenant 7 colonnes; chaque barre est un `<button>` (44 px de large effective) qui affiche le détail du jour dans une ligne sous le graphique (`role="status"`), hauteur de barre = `valeur / max(valeurs, 30 min)` (échelle commune, un jour à 0 garde un trait `border-border` de 2 px), barre `bg-accent`, jour courant avec contour `ring-2 ring-accent`, séances `estimate` en trame hachée (`bg-[repeating-linear-gradient(...)]` sur `bg-accent` / motif SVG) + légende textuelle. Valeur numérique en texte sous chaque barre (`text-xs` autorisé pour une légende, pas pour une action).
- Vue Mois: grille calendrier 7 colonnes, chaque jour est une cellule 44 px avec le NUMÉRO du jour et la valeur en minutes (ou point) et 4 niveaux d'intensité (`bg-accent/20`, `/40`, `/70`, `/100` avec texte `text-accent-foreground` au-dessus de 70 %): pas de couleur seule. Jours hors mois en `text-muted`.
- Vue Année: 12 barres (mois), même technique; Jour: liste des séances du jour (heure, livre, durée, source), avec « Modifier » / « Supprimer » (menu ⋯ → `Sheet`).
- Alternative texte obligatoire: bouton « Voir sous forme de tableau » (bascule vers un `<table>` accessible avec `<caption>`, `scope`, mêmes données) et lecteurs d'écran: le tableau existe aussi dans un bloc `sr-only` non redondant avec `role="img"` (le `role="img"` porte un résumé, le tableau détaillé suit).
- Couleurs: uniquement `bg-accent`, `bg-border`, `text-muted`, `ring-accent` (variables de thème); aucune teinte codée en dur; contrastes vérifiés dans les 4 thèmes (clair, sombre, couleur, auto).
- Tablette (`md`): cartes en grille 4 colonnes, graphique pleine largeur; PC (`lg`): colonne droite « Livres lus » (`lg:grid-cols-[2fr_1fr]`).

### 7.5 Page Progrès > Défis et Classement

Défis:
```
┌────────────────────────────┐
│ Défis             [ + Défi ]│
│ ┌────────────────────────┐ │
│ │ Objectif 2026           │ │  carte existante (GoalBar), lien Modifier
│ │ 18 sur 24 livres  75 %  │ │
│ ├────────────────────────┤ │
│ │ 3 h cette semaine       │ │
│ │ 1 h 54 / 3 h  ▓▓▓░░ 63 %│ │  texte « Dans les temps » (neutre)
│ │ Reste 1 h 06 · 4 jours  │ │
│ └────────────────────────┘ │
│ ▸ Terminés (4)             │  réussis ✓ / « Pas cette fois » + Réessayer
└────────────────────────────┘
```
Chaque carte est un bouton 44 px+ qui ouvre une `Sheet` de détail (calendrier des jours atteints pour `dayswithmin`, mini-classement pour `friends`).

Classement:
```
Mobile                          PC
┌────────────────────────────┐  ┌──────────────────────────────────────┐
│ Classement                  │  │ Classement   (Temps)(Livres)(Pages)(XP)│
│ (Temps)(Livres)(Pages)(XP)  │  │ (Semaine)(Mois)(Année)(Toujours)  ‹ ›  │
│ (Semaine)(Mois)(Année)(∞)   │  │ ┌ podium ┐ ┌ liste ──────────────────┐ │
│    ② Léa    ① Marc  ③ Sam  │  │ │ 2 1 3  │ │ 4  Zoé        2 h 10    │ │
│    8 h 05   9 h 30  7 h 40 │  │ │        │ │ 5  Toi  (moi) 1 h 50    │ │
│ ─────────────────────────  │  │ └────────┘ └──────────────────────────┘ │
│ 4  Zoé               2 h 10 │  └──────────────────────────────────────┘
│ …                           │
│ ▓ 5  Toi              1 h 50▓│  ligne « Moi » collante
└────────────────────────────┘
```
- Podium: 3 colonnes de hauteurs 1/0,85/0,7, numéros en TEXTE (« 1 », « 2 », « 3 », pas de médailles seules), cadre de profil de chaque lecteur.
- Ligne « Moi »: `bg-surface` + `border-accent`; texte « Tu es 5e sur 12 ». Écart au suivant exprimé positivement (« 20 min pour dépasser Zoé » — OPTIONNEL, désactivé par défaut: option « Afficher l'écart avec le suivant » dans Réglages).
- États: pas encore opt-in -> carte « Participer au classement » avec explication en 3 lignes et interrupteur; pas d'amis -> « Invite un ami pour comparer vos lectures » (lien vers le social, « à raccorder »); période sans données -> « Personne n'a lu cette semaine pour l'instant ».
- Les cartes de défis entre amis ouvrent le même composant `Leaderboard` avec `userIds`/dates restreints.

### 7.6 Profil, niveau et badges; fin de séance

- Profil (écran du social « à raccorder »; si absent, section en haut de `/settings` ou page `/profil` minimale): cadre + avatar/alias, « Niveau 12 · Rat de bibliothèque », barre XP, série (actuelle/meilleure), galerie de badges (3.5), « Nouveautés » (liste des 20 dernières récompenses), lien « Comment gagner de l'XP ». Un composant `GameSummary` autonome (props: `summary`) est livré avec le lot 3 pour que le social l'inclue dans sa page profil SANS conflit de fichier.
- Fin de séance: 1.3, avec le bloc de récompenses sous le bouton (XP par ligne, montée de niveau, badges obtenus), `role="status"`; fermeture auto 1,5 s seulement s'il n'y a rien à lire (aucune récompense), sinon bouton « Continuer ».
- Profil des autres (amis): niveau, titre, badges, série SI l'ami le permet (même réglage `leaderboardOptIn`/`showTimes`; « à raccorder »).

### 7.7 Réglages

Section « Lecture et progression » (nouvelle, dans `settings/page.tsx`, entre l'objectif et Goodreads): objectif du jour (stepper, vide = aucun), vitesse de lecture (pages/h, « mesurée: 38 » ou saisie), « Garder l'écran allumé », interrupteur gamification, « Participer au classement », « Montrer mon temps de lecture », pseudonyme, cadre/titre, « Comment gagner de l'XP », « Effacer ma progression de jeu ». Lignes de 56 px, interrupteurs 44 px (mobile.md E).

### 7.8 Accessibilité

- Interactions: cibles >= 44 px, champs 16 px, `aria-pressed` sur les puces, `aria-live="polite"` pour les récompenses, jamais d'information par la couleur seule (texte, motifs, numéros), contrastes via variables de thème, focus visible, ordre de focus logique dans les feuilles, retour de focus au déclencheur (comportement `Sheet`).
- Graphiques: 7.4.
- Animations: 3.8. Chrono: pas d'`aria-live` à la seconde.
- Textes en français, pluriels corrects (« 1 jour », « 2 jours »), durées lisibles (`formatDuration(sec)`: « 1 h 05 », « 24 min », « moins d'une minute »; fonction pure testée).
- Lecteur d'écran: le podium est une liste ordonnée `<ol>` avec rang explicite.

## 8. Lots (indépendants, ordonnés par valeur)

Ordre recommandé: 1 -> 2 -> 3 -> 4. Chaque lot est livrable seul; 2 dépend de 1 pour les données de temps; 3 de 1; 4 du social et de 3 (XP) pour le critère XP (les critères Temps/Livres/Pages marchent avec le seul lot 1).

### Lot 1 — Séances, minuteur, statistiques (valeur maximale, taille: grand)

- Données: `ReadingSession`, `ReadingDay`, `GameProfile` (section 1.6), migration `..._reading_sessions`.
- Pur: `periods.ts`, `readingTime.ts` (+ `formatDuration`).
- Base: `sessions.ts`; routes `POST/PATCH/DELETE /api/sessions`, `GET /api/stats`, `PUT /api/game/settings` (champs `dailyGoalMin`, `pagesPerHour`, `keepAwake` seulement).
- Hors ligne: `kind: "session"` dans `offlineQueue.ts` et `offlineClient.ts`.
- UI: `ReadingTimerProvider` (layout `(app)`), `TimerSheet`, pastille, `SessionEndSheet`, `ManualSessionSheet`, `TodayCard` (accueil), page `/progres` (onglet Stats), `BarChart`, `MonthGrid`, section Réglages « Lecture et progression » (sans les interrupteurs de gamification), suggestion d'estimation sous `ProgressControl`.
- Streak affichée sans XP (série seule).
- Dépendances: `Sheet`/`BottomNav` du lot 1 mobile (créer en premier). À défaut, version minimale: un panneau en ligne dans la page (non modal) sans `Sheet`.
- Conflits de fichiers: `(app)/page.tsx` (insertion d'UNE ligne `<TodayCard />`), `(app)/layout.tsx` (insertion du provider + pastille), `Nav.tsx` (entrée « Progrès », mobile lot 1), `offlineQueue.ts`/`offlineClient.ts` (type de `kind` et `send()`), `schemas.ts`, `settings/page.tsx` (une section). Tout le reste en fichiers neufs.
- Tests Vitest (8.1).
- Validation manuelle: 8.2. Risques: R1, R2, R3. Taille: grand (3 à 5 sessions de travail).

### Lot 2 — Défis temporels (taille: moyen)

- Données: `Challenge`, `ChallengeMember` (personnels seulement; `scope = "personal"`), migration additive.
- Pur: `challenges.ts` (progression, états, suggestions, `percentOf` extrait de `goals.ts`); base `challengesDb.ts`.
- Routes: `GET/POST /api/challenges`, `PATCH/DELETE /api/challenges/[id]`.
- UI: `ChallengeCard`, `ChallengeSheet` (suggestions + création), onglet Défis de `/progres`, ligne « défis » dans `TodayCard`.
- Intégration: détection de `doneAt` à la création/fin de séance, fin de livre, chapitre.
- Dépendances: lot 1. Conflits: `goals.ts` (extraction minimale de `percentOf`, tests existants inchangés), `TodayCard`.
- Risques: R4. Taille: moyen.

### Lot 3 — XP, niveaux, badges, cosmétiques (taille: grand)

- Données: `XpEvent`, `UserBadge`, colonnes `GameProfile.totalXp/levelSeen/titleCode/frame`; migration additive.
- Pur: `xp.ts`, `badges.ts`; base `xpDb.ts`; `rebuildXp` (script de maintenance).
- Routes: `GET /api/game/summary`, `PUT /api/game/settings` (étendu), `POST /api/game/reset`; points d'insertion 6.4 (library `read`, chapitres, avis, notes).
- UI: `GameSummary`, `LevelBar`, `BadgeGrid`, `RewardToast`, ligne XP de `TodayCard`, galerie, « Comment gagner de l'XP », interrupteur « Masquer la gamification », cadres de profil.
- Dépendances: lot 1 (séances); `finish`/`review` utilisent les routes existantes. Conflits: `api/library/route.ts`, `api/chapters/read/route.ts`, `ReviewEditor`/route avis, `notes.ts` (une ligne d'appel chacun, non bloquante), page profil du social (utiliser `GameSummary`, voir 9.3).
- Risques: R5, R6. Taille: grand.

### Lot 4 — Classement et défis entre amis (taille: moyen à grand)

- Dépend de: social (amis acceptés, pseudo, identifiant public), lot 1 (`ReadingDay`), lot 3 (critère XP, sinon masquer ce critère).
- Données: colonnes `GameProfile.leaderboardOptIn`, `showTimes`, `alias`; `ChallengeMember` invités (déjà au schéma lot 2).
- Pur: `leaderboard.ts`; base `leaderboardDb.ts` avec `friendIdsOptedIn` (adaptateur vers le social, 9.2).
- Routes: `GET /api/leaderboard`, `POST /api/challenges/[id]/respond`, extensions de `POST /api/challenges` (`scope: "friends"`, `memberIds`).
- UI: onglet Classement, `Podium`, `LeaderboardRow`, ligne « Moi » collante, invitations de défi, réglages de confidentialité.
- Risques: R7, R8. Taille: moyen à grand.

### 8.1 Tests Vitest (fonctions pures, cas limites précis)

`src/lib/periods.test.ts`:
- `localDayKey`: `2026-12-06T22:59:59Z` -> « 2026-12-06 »; `2026-12-06T23:00:00Z` -> « 2026-12-07 » (minuit Paris en hiver, UTC+1); `2026-06-30T21:59:59Z` -> « 2026-06-30 »; `2026-06-30T22:00:00Z` -> « 2026-07-01 » (été, UTC+2).
- `nextLocalMidnight`: depuis `2026-03-28T23:30:00Z` (00:30 le 29 mars local) = `2026-03-29T22:00:00Z` (jour de 23 h: passage à l'heure d'été le 29 mars 2026); depuis `2026-10-24T22:30:00Z` = `2026-10-25T23:00:00Z` (jour de 25 h: retour à l'heure d'hiver le 25 octobre 2026).
- `splitByDay`: séance `2026-12-06T22:30:00Z` de 3600 s (23 h 30 à 0 h 30 local) -> `[{ "2026-12-06", 1800 }, { "2026-12-07", 1800 }]`; séance de 3600 s à `2026-03-29T00:30:00Z` (nuit du changement d'heure, 1 h 30 locale à 3 h 30 locale) reste un seul jour, somme = 3600; une séance qui couvre 2 minuits (4 h max: impossible; test avec 100 000 s pour la robustesse) renvoie 3 jours dont la somme = durée.
- `isoWeek`: `2026-12-06` (dimanche) -> semaine 49 de 2026; `2026-12-07` -> semaine 50; `2026-12-31` -> semaine 53 de 2026; `2027-01-01` -> semaine 53 de 2026; `2025-12-29` -> semaine 1 de 2026; `2024-12-30` -> semaine 1 de 2025.
- `periodRange("week", "2026-12-06")` -> `2026-11-30` à `2026-12-06` (lundi à dimanche, 7 jours); `periodRange("week", "2026-12-07")` -> `2026-12-07` à `2026-12-13`; `periodRange("month", "2028-02-10")` -> `2028-02-01` à `2028-02-29` (bissextile); `periodRange("year", "2026-06-01")` -> 365 jours; `addDays("2026-03-28", 2)` = `2026-03-30` (pas d'heure d'été dans les clés); `diffDays("2026-03-29", "2026-03-30")` = 1.
`src/lib/readingTime.test.ts`:
- `validateSession`: 59 s refusé; 60 s accepté; 14 400 s accepté; 14 401 s refusé; début à maintenant + 6 min refusé; maintenant + 4 min accepté; `startPage > endPage` refusé.
- `creditedPages`: 30 pages en 5 min -> 17 (ceil(5*3)+2); 10 pages en 30 min -> 10; pages déclarées null -> 0; durée 60 s et 5 pages -> 5.
- `trimOverlap`: aucun chevauchement -> inchangé; chevauchement partiel au début -> début repoussé; séance englobée par une existante -> `null` (refus `overlap`); candidat coupé en deux par une séance existante -> garde le plus long morceau; reste < 60 s -> `null`; séances adjacentes (fin = début) n'ont pas de chevauchement.
- `estimateSeconds`: 20 pages à 40 pages/h -> 1800 s; 0 page -> 0; plafonné à 14 400.
- `personalPagesPerHour`: 4 séances -> `null` (< 5); 5 séances de 30 pages/h chacune -> 30; valeur aberrante 400 p/h -> bornée à 150; séances `estimate` ignorées.
- `computeStreak`: jours consécutifs 1..7 -> current 7; un trou isolé (jours 1,2,4,5) -> continue, current 4 (jours lus) avec `restUsed = 1`; deux trous isolés à moins de 7 jours d'écart (jours lus 1, 3, 5, aujourd'hui = 5) -> le premier trou (jour 2) est rattrapé, le second (jour 4) casse la série: `current` = 1 (jour 5 seul), `best` = 2 (jours 1 et 3, jour de repos non compté), `restUsed` = 0 pour la série courante; deux jours manqués d'affilée -> cassée, `alive` faux, `best` conservé; aujourd'hui non lu mais hier lu -> alive vrai; aujourd'hui non lu, hier manqué, avant-hier lu, grâce dispo -> alive vrai; grâce déjà utilisée dans les 7 jours -> alive faux; liste vide -> 0/0; doublons et désordre dans l'entrée -> même résultat; passage de mois et d'année (31 déc -> 1 janv) continu; changement d'heure (28, 29, 30 mars 2026) continu.
- `rankSecondsForDay`: `estimate` ignoré; 2 séances `manual` de 2 h chacune -> 3 h (plafond manuel); `timer` 13 h cumulées -> 12 h (plafond classement); mélange `timer` 1 h + `manual` 4 h -> 1 h + 3 h = 4 h.
- `formatDuration`: 0 -> « moins d'une minute »; 59 -> idem; 60 -> « 1 min »; 3900 -> « 1 h 05 »; 7200 -> « 2 h ».
`src/lib/xp.test.ts`:
- `cumXp`: 1 -> 0; 2 -> 100; 3 -> 280; 10 -> 3780; 60 -> 142 764. `levelFromXp`: 0 -> 1; 99 -> 1; 100 -> 2; 279 -> 2; 280 -> 3; 3779 -> 9; 3780 -> 10; valeur négative -> 1. Monotonie: pour n de 1 à 100, `levelFromXp(cumXp(n)) === n` et `levelFromXp(cumXp(n) - 1) === n - 1` (n >= 2).
- `titleForLevel`: 1 et 4 -> « Feuilleteur »; 5 -> « Marque-page »; 10 -> « Rat de bibliothèque »; 59 -> « Grand Bibliothécaire »; 60 et 250 -> « Boss des livres ».
- `sessionXp`: `timer` 30 min -> 30; `timer` 59 s -> 0 (refusé en amont, test défensif); `timer` 4 h -> 120 (plafond jour); `estimate` 30 min -> 15; `manual` à 8 jours -> 0 (`MAX_PAST_DAYS_FOR_XP`); `manual` à 7 jours -> plein.
- `newPagesBeyond`: (10, 30, highWater 0) -> 20; (10, 30, 25) -> 5; (10, 30, 30) -> 0; (10, 30, 50) -> 0; `startPage > endPage` -> 0; null -> 0. Exemple de relecture: séance 1 pages 0 à 50, séance 2 pages 20 à 60 -> 50 puis 10.
- `applyDailyCaps`: événements `time` 100 + `pages` 30 + `chapter` 40 + `note` 10 le même jour -> total accordé 180 (<= 200), avec `time` plafonné à 100; `time` 120 + `pages` 40 + `chapter` 50 + `note` 10 = 220 -> 200 accordés, le dernier en ordre chronologique réduit; ordre d'arrivée mélangé -> même résultat que l'ordre chronologique; `finish` et `badge` hors plafond; déterminisme: deux appels identiques -> égalité profonde.
- Idempotence (base, modèle de `syncOps.test.ts`): `recordSessionXp` appelé 2 fois avec la même séance -> 1 seule ligne `XpEvent`, `totalXp` identique; `rebuildXp` appelé 2 fois -> même total; `setChapterRead` coché/décoché/recoché -> 5 XP une seule fois.
- `finish`: `finishedAt` il y a 8 jours -> 0 XP; import (source synchro) -> 0 XP de fin mais `legacy` une fois; 4e livre du jour -> 0; avis de 139 caractères -> 0, de 140 -> 10, deuxième modification -> pas de doublon.
`src/lib/badges.test.ts`: `evaluateBadges` sur compteurs: aucun -> aucun badge; 1 séance -> `first-session`; 36 000 s -> `time-10h` mais pas `time-50h`; série 7 -> `streak-7`; 9 livres -> pas `books-10`; badges déjà obtenus non renvoyés; `genres-3` avec 2 genres -> non; insertion `awardBadges` rejouée -> pas de doublon (`@@unique`).
`src/lib/challenges.test.ts`:
- Progression: `minutes` 180 cible, 114 min -> `percent` 63, `barPercent` 63, `remaining` 66; valeur 180 -> 100 `reached`; valeur 181 -> `percent` 100 (non plafonné: 100,5 => 100) et `barPercent` 100; 99,6 % ne s'affiche jamais 100 (floor).
- `dayswithmin`: 20 min x 5 jours: jours à 19 min 59 s ne comptent pas (19*60+59 < 1200), 20 min pile compte.
- États: avant `startDay` -> `upcoming`; pendant -> `active`; valeur >= cible -> `succeeded` même après `endDay`; fin de période sans cible -> `missed`; `doneAt` figé (réduire la valeur après réussite ne repasse pas en `active`).
- Bornes de création: `books` 0 et 366 refusés; `endDay < startDay` refusé; durée > 366 jours refusée; `dayswithmin` sans `dailyMin` refusé; 11e défi actif refusé.
- Suggestions: générées à partir de `now` = dimanche 6 déc. 2026 (la suggestion « semaine » cible la semaine du 7 au 13 déc.); `now` = lundi 7 déc. 2026 à 00:30 Paris (= dimanche 22 h 30 UTC) -> semaine du 7 déc. (minuit Paris).
- Non-régression: `goals.test.ts` inchangé et vert; `computeGoalProgress` renvoie les mêmes valeurs qu'avant l'extraction de `percentOf`.
`src/lib/leaderboard.test.ts`:
- Rangs: `[10, 8, 8, 5]` -> `[1, 2, 2, 4]`; tous égaux -> tous 1; une seule ligne -> `[1]`; valeurs 0 -> sans rang.
- Tri des ex æquo: critère secondaire puis alias alphabétique insensible à la casse; le viewer non favorisé.
- `windowAround(rows, meIndex, top = 20, around = 3)`: 12 lignes -> toutes; 120 lignes et moi 2e -> top 20 sans doublon; moi 87e -> top 20 + lignes 84..90, séparateur « … »; moi dernier -> top 20 + 3 précédentes + moi.
- `availableCriteria`: `showTimes = false` -> `["books", "xp"]`; true -> les 4.
- Opt-in: viewer non opt-in -> erreur `optin-required`; ami non opt-in absent des lignes; le viewer jamais renvoyé avec l'email (test de forme du DTO).
- Période: semaine précédente d'ancrage `2026-11-30` renvoie `2026-11-23` à `2026-11-29`; critère XP « depuis toujours » lit `totalXp`.
Rendu (si l'infra existe, sinon manuel): `BarChart` donne un `aria-label` contenant les 7 valeurs; barres à 0 rendues; hauteur max = 100 %; pas de classe de couleur en dur (test de chaîne sur les classes: aucune `#hex` ni `bg-red`/`bg-green`).

### 8.2 Validations manuelles

Lot 1:
- Démarrer le minuteur, fermer l'onglet/la PWA 2 min, rouvrir: le chrono a continué de façon juste (horodatages); pause puis reprise: pas de temps ajouté pendant la pause.
- Laisser tourner, passer l'iPhone en veille 15 min, rouvrir: « Tu lisais encore ? » avec « Arrêter à ma dernière activité » préselectionné.
- Terminer: durée et page préremplies; enregistrer; l'accueil met à jour le temps du jour; la page avance (progression ne fait que monter), Goodreads reçoit une seule progression (si l'écriture est activée).
- Mode avion: terminer une séance, recharger, réseau rétabli: une seule séance (aucun doublon), temps du jour correct.
- Séance à 23 h 30 qui finit à 0 h 30: temps réparti sur les deux jours dans la vue Mois; la série et l'objectif du jour se calculent par jour local.
- Saisie manuelle: séance future refusée; séance chevauchant une existante: raccourcie avec message; séance de 5 h refusée.
- Estimation: avancer de 20 pages sans séance: la puce propose ~30 min; l'accepter crée une séance hachée « estimée ».
- Stats: graphique lisible dans les 4 thèmes, navigable au clavier et au lecteur d'écran, tableau alternatif correct; mobile 360 px sans défilement horizontal; tablette 768 et PC 1280.
- Changement d'heure: vérifier les semaines du 29 mars et du 25 octobre 2026 (totaux justes).
Lot 2: créer par suggestion en 3 appuis; défi réussi n'affiche rien de punitif en cas d'échec; objectif annuel inchangé (carte, modification, année précédente).
Lot 3: XP identique après rejeu de la file hors ligne; cocher/décocher un chapitre ne double pas; interrupteur « Masquer la gamification » masque XP/niveau/badges/toasts partout (accueil, fiche, profil, fin de séance); `prefers-reduced-motion` actif: aucune animation, tout est lisible en texte.
Lot 4: deux comptes amis, un seul opt-in: l'autre n'apparaît pas; opt-in des deux: classement symétrique; masquer le temps: le critère Temps disparaît pour lui; égalités affichées « ex æquo »; ligne « Moi » collante visible en bas sur mobile, au-dessus de la barre basse; 120 participants simulés: top 20 + fenêtre.

## 9. Raccords au social (« à raccorder »)

`docs/specs/social.md` n'existait pas à la rédaction. Hypothèses compatibles à vérifier lors de la lecture de cette spec:

### 9.1 Ce que le social fournit

- Un modèle d'amitié ACCEPTÉE (symétrique ou par suivi réciproque). Hypothèse retenue: `Friendship { userId, friendId, status: "pending" | "accepted" }`; seul `accepted` ouvre l'accès aux données de gamification.
- Un identifiant/pseudo public (`Profile.handle`, alias d'affichage) et un avatar/cadre.
- Un fil d'actualité qui peut consommer des événements: `level-up`, `badge`, `challenge-done`, `book-finished`. Ce document PUBLIE ces événements via une fonction `publishActivity(userId, type, payload)` fournie par le social (si absente: no-op), et n'implémente PAS le fil.
- La confidentialité par défaut du social prévaut: aucun événement de gamification n'est partagé sans réglage explicite (même interrupteur « Participer au classement », ou option dédiée « Partager mes réussites dans le fil », défaut non).

### 9.2 Adaptateur

Un seul point de contact, `src/lib/socialAdapter.ts` (créé au lot 4, ou stub avant):
- `friendIdsOptedIn(viewerId): Promise<string[]>` = amis acceptés dont `GameProfile.leaderboardOptIn = true`.
- `areFriends(a, b): Promise<boolean>`.
- `publicIdentity(userId): { handle, displayName, frame }` (alias du classement prioritaire).
- Tant que le social n'existe pas, le stub renvoie `[]` et le lot 4 reste désactivé (onglet Classement et défis amis masqués), sans casser les lots 1 à 3.

### 9.3 Fichiers à fort risque de conflit et ordre

- Profil (page du social): le lot 3 livre `GameSummary` seul; le social l'intègre. Ne pas créer `/profil` si le social le fait; sinon page minimale supprimable.
- Accueil `(app)/page.tsx`: le lot 1 y ajoute `<TodayCard />` (une ligne); les chantiers mobile (lot 4: Découvrir) et chapitres (bandeau « En cours ») touchent la même page: faire ces insertions APRÈS leurs fusions ou en commits séparés.
- Fiche `book/[id]/page.tsx`: ce chantier n'y ajoute que le bouton « ▶ Je lis » et « Ajouter une séance » dans le dock/menu (via un composant `ReadButton` neuf); le dock collant de mobile.md 3.6.C est le bon endroit: coordonner avec mobile lot 2.
- Ordre global conseillé: mobile lot 0 et 1 (Sheet, BottomNav) -> gamification lot 1 -> lot 2 -> social (amis, profil, fil) -> gamification lots 3 et 4 (ou lot 3 avant social, lot 4 après). Le lot 3 ne dépend pas du social et peut précéder.

## 10. Risques et parades

- R1 Minuteur sur iOS: la PWA peut être tuée en arrière-plan; parade: état en `localStorage` + horodatages (aucun `setInterval` comme source de temps), battement de coeur `lastSeenAt`, feuille « Tu lisais encore ? ». `localStorage` purgé par iOS après 7 jours d'inactivité: la séance en cours est courte, risque accepté.
- R2 Fuseau et heure d'été: tout en clés de jour `Europe/Paris` via `Intl`, tests aux deux changements d'heure; un utilisateur à l'étranger voit ses jours en heure de Paris (limite connue, `tz` paramétrable plus tard).
- R3 Cohérence `ReadingDay` (cache): recalcul idempotent par jour, `rebuildReadingDays` en secours; écritures concurrentes (2 appareils) protégées par la transaction + `upsert` unique.
- R4 Incohérence défi/objectif annuel: l'objectif annuel garde sa table; extraction de `percentOf`/`parts` sans modifier la sortie, vérifiée par `goals.test.ts` existant.
- R5 Dérive de l'XP: `totalXp` n'est jamais incrémenté, toujours recalculé; recalcul total par `rebuildXp`; `levelSeen` évite une baisse affichée.
- R6 Genres: les genres viennent des fournisseurs (non stockés). Le badge `genres-3` exige de persister les genres à la fin d'un livre: ajouter `Book.genres String?` (JSON) alimenté au passage à « lu » depuis `providers/genres.ts`; tant que ce n'est pas fait, le badge est masqué. Décision par défaut: différer `genres-3` (ne pas bloquer le lot 3).
- R7 Vie privée du classement: opt-in par défaut désactivé, aucun email, aucun non-ami; test de forme du DTO; revue de chaque requête (`userId IN (amis opt-in)`).
- R8 Performance du classement sur SQLite: `GROUP BY` indexé sur `ReadingDay`/`XpEvent`, lots de 500, cache 30 s; au-delà de quelques milliers d'amis, passer à Postgres ou pré-agréger par semaine (hors périmètre).
- R9 Mécaniques toxiques: interrupteur global, aucune perte, pas de notification de dépassement, ton neutre des défis ratés; relire les textes avant livraison.
- R10 Tricherie par saisie manuelle: plafonds, 7 jours, exclusion des estimations du classement; limite assumée (entre amis).
- R11 Plusieurs appareils: deux minuteurs simultanés (un sur chaque appareil) créent deux séances qui se chevauchent; `trimOverlap` rogne la seconde. Option future: minuteur côté serveur (non retenue pour la simplicité hors ligne).
- R12 Migrations: client Prisma verrouillé par le serveur de dev; ne pas lancer `generate`/`migrate` pendant son exécution; le code TypeScript qui référence les nouveaux modèles ne compile qu'après régénération.
- R13 Coût d'écriture: une séance déclenche plusieurs écritures (séance, jour, XP, badges, défis); tout dans une transaction courte; badges et défis en `after()` si la latence dépasse ~300 ms.
- R14 Modèle de file: tout code qui suppose `"note" | "review" | "chapter"` doit gérer `"session"` (même vigilance que pour `chapter`).

## 11. Décisions ouvertes et choix par défaut

| Décision | Choix par défaut |
|---|---|
| Minuteur côté serveur ou appareil | Appareil (localStorage), pas de table; une séance n'existe qu'à la fin |
| Durée max d'une séance | 4 h; au-delà, refus (le minuteur propose de couper) |
| Total journalier plafonné | 16 h (stats), 12 h (classement) |
| Seuil d'un « jour de lecture » (série) | 5 min, 5 pages, un chapitre ou un livre terminé |
| Jours de grâce | 1 jour de repos par semaine glissante, affiché sans culpabilité |
| Estimation automatique | Suggestion en un appui, jamais automatique |
| Vitesse par défaut | 40 pages/h, médiane personnelle dès 5 séances |
| Gamification par défaut | Activée, désactivable; l'XP continue d'être enregistrée en silence quand masquée |
| Classement par défaut | Désactivé (opt-in), temps visible précoché à l'opt-in, pseudonyme modifiable |
| Courbe de niveaux | `cumXp(n) = 40k² + 60k`, `k = n - 1`; niveau max illimité, titre final « Boss des livres » à 60 |
| Barème | Voir 3.2, versionné (`RULES_VERSION = 1`), recalculable |
| Défis entre amis | Chacun son défi (tous peuvent réussir) + mini-classement; max 10 participants |
| Défi raté | Libellé « Pas cette fois », aucun retrait d'XP/badge, bouton « Réessayer » |
| Nombre de défis actifs | 10 max, avertissement doux à 3 |
| Fin de livre importée | Aucun XP de fin (XP « bienvenue » une fois, 300 max); compte pour les badges de compteurs |
| Genres (badge) | Différer `genres-3` tant que les genres ne sont pas stockés |
| Navigation | Onglet « Progrès » (Stats / Défis / Classement), barre basse à 5 onglets |
| Notifications | Dans l'appli seulement; pas de push; pas de rappel quotidien |
| Fuseau | Europe/Paris (constante `GOAL_TIMEZONE`), paramétrable plus tard |
| Écart avec le suivant dans le classement | Désactivé par défaut (option) |
| Ordre des lots | 1 séances/minuteur/stats, 2 défis, 3 XP/niveaux/badges, 4 classement + défis amis |
