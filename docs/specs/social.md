# Spécification: social (profil, amis, avis partagés, discussions par chapitre, spoilers, condensé, fil, notifications)

Statut: à implémenter par lots. Aucun code de production dans ce document.
Étude préalable des applications proches: `docs/etude-apps.md`.
Format et conventions: comme `docs/specs/chapitres.md` (diff Prisma, routes + zod + droits, UI, accessibilité, tests, risques).

Demande de l'utilisateur (reprise fidèle): fonctionner en social avec deux personnes ou quelques proches; échanger par commentaires comme des discussions directement sur le livre, surtout par CHAPITRE (une NOTE et un AVIS par chapitre, et pouvoir RÉPONDRE); proposer un résumé/condensé des notes de lecture à la fin du livre pour préparer l'avis final; l'avis final est PARTAGÉ avec le compte; PROFIL (petite photo, description) et petit FIL D'ACTU; répondre aux avis des autres; mettre des éléments en SPOILER avec une barre d'outils sur les champs de message.

Compléments de cadrage (utilisateur):
- Le social ne se limite PAS à deux personnes: le modèle est N-à-N, tout est paginé et indexé, tout est privé par défaut, les invitations et débits sont limités.
- Mobile d'abord (iPhone, PWA): cibles >= 44 px, une colonne, barre de navigation basse, feuilles modales (bottom sheets) pour les réponses et la barre spoiler, gestion du clavier virtuel, aucune colonne dense.

Décisions déjà prises (à respecter): pastille de messages non lus par chapitre (`UnreadBadge`, prop `unread` de `ChapterSquare`/`ChapterGrid` non alimentée); chapitres verrouillés tant que les précédents ne sont pas lus (confirmation pour sauter); les discussions d'un chapitre restent invisibles tant qu'il est verrouillé.

## 0. Constat sur l'existant

- `User`: `id`, `email`, `name?`, `passwordHash`. Pas de pseudo, pas de description, pas de photo. Inscription par code d'invitation (`INVITE_CODE`, `src/lib/invite.ts`): cela crée des COMPTES, pas des relations entre comptes.
- `Review`: une ligne par `(userId, bookId)`, `rating`, `content` (max 20 000 via `reviewInput`), `visibility String @default("private")` avec le commentaire « private | followers | public (V2) ». `saveReview` supprime la ligne si note et texte sont vides. Aucun code ne lit `visibility` aujourd'hui.
- L'avis part vers Goodreads: la note (`enqueueRating`) et le texte (`enqueueReview`, `pushReview` dans `goodreadsReviews.ts`, comparaison `sameText` et fusion à trois voies via `GoodreadsSnapshot`). L'import Goodreads peut aussi écrire `Review.content`.
- `ReadingNote` (privée, `chapter` déjà présent), `ChapterRead`, `BookChapters` (avec `titles`), `isLocked(read, total, chapter)` dans `src/lib/chaptersCore.ts`, `ChapterGrid` (reçoit déjà `unread?: Record<number, number>`), `rowLabel(... unread)`.
- `UnreadBadge({ count, inline })` existe, rien ne l'alimente.
- `RateLimiter` en mémoire (`src/lib/rateLimit.ts`): valable pour un seul processus.
- Hébergement: un seul petit serveur, base SQLite (fichier), pas de serverless (`docs/DEPLOIEMENT.md`).
- Écritures hors ligne: file IndexedDB pour notes, avis, chapitres lus.

## 1. Principes transverses

### 1.1 Confidentialité: qui voit quoi (règle de référence)

Tout est PRIVÉ par défaut. Une donnée ne devient visible d'un tiers que par un geste explicite de son auteur.

| Donnée | Auteur | Ami accepté | Non-ami / inconnu | Utilisateur bloqué |
|---|---|---|---|---|
| Notes de lecture (`ReadingNote`) | oui | jamais | jamais | jamais |
| Progression, statuts, étagères, chapitres lus | oui | jamais (seul le fil, si l'auteur l'active, expose « a commencé / terminé ») | jamais | jamais |
| Avis final (`Review`) | oui | seulement si `visibility = "friends"`; texte soumis à la règle anti-spoil 1.2 | jamais | jamais |
| Avis de chapitre (`ChapterReview`) | oui | seulement si publié ET si l'ami a lu ce chapitre (ou a terminé le livre) | jamais | jamais |
| Réponses (`Comment`) | oui | visibles avec leur parent, mêmes conditions que le parent | jamais | jamais |
| Profil (pseudo, nom, photo, description) | oui | oui | jamais (404, pas de page, pas d'annuaire) | non (404) |
| Activité (fil) | oui | seulement si `activityVisibility = "friends"` | jamais | jamais |
| E-mail, mot de passe, jeton Goodreads, statut de synchro | oui | jamais | jamais | jamais |

Règles:
- Fail-closed: toute valeur inconnue de `visibility` est traitée comme `private`. La valeur `public` reste RÉSERVÉE et inutilisée (rien n'est jamais public, pas de page sans connexion).
- Le non-ami reçoit une 404 (pas 403) pour ne pas révéler l'existence d'un pseudo, d'un avis ou d'une discussion.
- Pas d'annuaire ni de recherche d'utilisateurs: on devient ami uniquement par invitation (lot 1).
- Toute requête sociale passe par UN module d'accès `src/lib/social/access.ts` (fonctions pures + helpers Prisma), jamais par des `where` écrits au cas par cas dans les routes: `friendIdsOf(userId)`, `canSeeProfile`, `canSeeReview`, `canSeeChapterThread`. Une route qui lit des données d'un autre utilisateur sans passer par ce module est un défaut.
- Les routes sociales répondent `Cache-Control: private, no-store`; le service worker ne met jamais en cache `/api/social`, `/api/avatar`, `/api/chapter-reviews`, `/api/comments`, `/api/feed` (appareil possiblement partagé entre comptes: déjà géré par `isOtherUser`).

### 1.2 Règle anti-spoil (serveur, pas seulement interface)

Pour un lecteur V (viewer) et un auteur A, sur le livre B:
- **Discussion du chapitre c** (avis de chapitre + réponses): visible par V si et seulement si V est ami de A, aucun blocage, ET (V a une ligne `ChapterRead(V, B, c)` OU V a le statut « lu » sur B). Le simple déverrouillage (chapitre c-1 lu) ne suffit PAS: voir la discussion du chapitre c spoile le chapitre c. Le verrou de `isLocked` reste la règle d'interface; la règle serveur ci-dessus est plus stricte et indépendante de l'interface.
- Si le chapitre c est verrouillé ou non lu chez V: le serveur ne renvoie AUCUN contenu ni décompte pour ce chapitre (ni nombre d'avis, ni auteur, ni date). L'interface affiche seulement « La discussion apparaît quand vous avez lu ce chapitre. » (message fixe, identique qu'il y ait des messages ou non, pour ne rien révéler).
- Démarquer un chapitre comme lu (`ChapterRead` supprimée) masque de nouveau sa discussion pour V. Cohérent et sans état à nettoyer.
- **Avis final**: la note (étoiles) est toujours visible d'un ami; le TEXTE n'est envoyé que si V a terminé le livre (statut « lu ») ou demande explicitement à le lire (action « Lire l'avis (peut contenir des spoilers) », paramètre `reveal=1`). Un avis dont `spoilerAll = true` reste replié même après `reveal` tant que V n'a pas terminé le livre.
- **Numérotation des chapitres**: les chapitres sont ceux de l'exemplaire de chacun (`BookChapters.total` par utilisateur). Les numéros sont comparés tels quels. Si le total de A diffère de celui de V, l'interface affiche « Ses chapitres: 12, les vôtres: 10: la numérotation peut différer. » (le DTO contient `authorTotal`). Si V n'a pas défini de total, V ne voit les discussions que s'il a terminé le livre.
- **Aucune fuite hors discussion**: notifications, fil d'actualité, aperçus, titres de page, `aria-label` ne contiennent jamais de texte d'avis; ils disent seulement « X a répondu à votre avis ». Un passage spoiler y est de toute façon remplacé par « [spoiler] » (voir lot 4).

### 1.3 Échelle: du duo à un petit cercle (N-à-N)

- Relations: amitiés réciproques N-à-N (`Friendship`), pas de modèle « deux personnes » codé en dur. Plafond `MAX_FRIENDS = 50` par utilisateur (constante, erreur « Limite d'amis atteinte »), `MAX_ACTIVE_INVITES = 5`.
- Choix « amitié réciproque » plutôt que « abonnements » (suivre sans réciprocité): pour un cercle privé, la réciprocité évite qu'un compte reçoive des regards qu'il n'a pas acceptés. Abonnements asymétriques: écartés pour l'instant (note à l'implémenteur: le schéma ne les interdit pas; il suffirait d'une table `Follow` plus tard).
- Pagination partout (curseur sur `(createdAt, id)`), jamais de « tout charger »: listes d'amis (20), fil (20), notifications (20), commentaires (20 racines, réponses chargées par parent), avis des amis sur un livre (20).
- Index Prisma prévus sur chaque requête chaude (voir diffs). Aucune requête sociale sans `take`.
- Coût du fil: lecture « fan-in »: `Activity WHERE userId IN (amis visibles) ORDER BY createdAt DESC, id DESC LIMIT 21`, appuyée par l'index `[userId, createdAt]`. Avec 50 amis et quelques événements par jour, c'est négligeable; pas de table de distribution (fan-out) pour l'instant.
- Débits (réutiliser `RateLimiter`, clé `userId`): invitations 10/h, demandes/acceptations 20/jour, publications d'avis et réponses 30/min (burst) et 300/jour, photo 5/h, signalements 10/h, condensé IA 5/jour, `pulse` 60/min.
- Risque SQLite: un seul écrivain à la fois (WAL activé). Suffisant pour quelques dizaines d'utilisateurs actifs; au-delà de quelques centaines, ou pour plusieurs instances, prévoir PostgreSQL (le schéma note déjà la bascule). Points à reprendre à ce moment: stockage des photos (aujourd'hui en base, voir lot 1), `RateLimiter` partagé (Redis ou table), `Bytes` et `Float`.
- Limites de taille de texte: avis final 20 000 (existant), avis de chapitre 5 000, réponse 2 000, description de profil 200, pseudo 3 à 24 caractères.

### 1.4 Mobile d'abord (iPhone, PWA)

Règles communes à tous les lots:
- Une seule colonne. Cibles tactiles >= 44 px (boutons, étoiles, cases, éléments de liste). Pas de survol requis. Pas de défilement horizontal.
- Barre de navigation BASSE: Accueil, Listes, Chercher, Social (pastille de non lus), Profil/Réglages.
- Réponses, avis de chapitre et partage: composant `BottomSheet` (feuille modale) réutilisable, `src/components/BottomSheet.tsx`:
  - `role="dialog" aria-modal="true" aria-labelledby`, focus piégé, focus rendu au déclencheur à la fermeture, `Échap`, bouton « Fermer » de 44 px, geste de glissement vers le bas (facultatif).
  - Hauteur maximale 90 % de la hauteur visible. Le champ de saisie est collé en bas; la barre d'outils spoiler se place AU-DESSUS du clavier. Suivre le clavier virtuel iOS avec `window.visualViewport` (`resize`/`scroll`) pour ajuster `bottom`; ne pas utiliser `100vh`, utiliser `100dvh`.
  - Arrière-plan rendu `inert` (ou `aria-hidden`), défilement du fond bloqué.
  - Respect de `prefers-reduced-motion` (pas d'animation de glissement).
  - Zone sûre: `padding-bottom: env(safe-area-inset-bottom)`.
- Taille de police des champs >= 16 px (sinon iOS zoome à la mise au point).
- Brouillons conservés dans `localStorage` (clé par utilisateur, comme `ReviewEditor`) pour survivre à une fermeture de la PWA.
- Pas de saisie sociale hors ligne en V1 (voir 1.6).

### 1.5 Goodreads: ne rien casser

- Aucune donnée sociale ne part vers Goodreads: ni profil, ni amis, ni avis de chapitre, ni réponses, ni fil. Aucune modification des tables `SyncOp`, `GoodreadsSnapshot`, `SyncLink` par le social.
- Le partage d'un avis est un état LOCAL (`Review.visibility`, `Review.spoilerAll`). Il ne déclenche aucune file Goodreads. Le flux existant (`PUT /api/reviews` -> `enqueueRating` / `enqueueReview`) est inchangé; la note et le texte continuent de se synchroniser comme avant, que l'avis soit privé ou partagé.
- L'import ou la fusion Goodreads qui crée ou met à jour un `Review` ne touche JAMAIS `visibility` ni `spoilerAll` (un avis importé reste privé; un avis partagé le reste). Vérifier `ingestGoodreads.ts` et `goodreadsSnapshot.ts`: tout `upsert` de `Review` ne doit écrire que `rating` et `content`.
- Garde-fou de suppression: `saveReview` supprime la ligne si note et texte sont vides. Si l'avis a des réponses (`Comment`), la cascade les détruirait. Règle: si au moins un `Comment` lié existe, ne pas supprimer; vider `content`/`rating` et repasser `visibility` à `private` (les réponses sont conservées mais invisibles). Même garde pour la suppression venant de `goodreadsRemovals.ts`.
- Marqueurs de spoiler et Goodreads: le texte stocké contient `||...||` (lot 4). Avant d'envoyer le texte à Goodreads (`pushReview`), convertir les marqueurs; après lecture depuis Goodreads, convertir en sens inverse. Format cible Goodreads: balise `<spoiler>…</spoiler>` (**hypothèse à vérifier à la main** sur un compte réel avant de l'activer; en cas de doute, repli: retirer les marqueurs et garder le texte, avec avertissement « les spoilers ne sont pas masqués sur Goodreads »). Les comparaisons de `sameText` et la fusion à trois voies doivent comparer des textes dans la MÊME forme (convertir la valeur locale avant comparaison). C'est le point le plus risqué du lot 4: couvert par des tests dédiés.

### 1.6 Écriture hors ligne

V1: toutes les écritures sociales (publier, répondre, modifier, inviter) exigent d'être en ligne; en cas d'échec réseau, le brouillon reste dans `localStorage` et le message est « Reconnectez-vous pour publier. ». Raison: ordre et droits (un ami peut avoir été retiré entre-temps), pas de `clientId` à gérer. Évolution possible (hors périmètre): `kind: "comment"` dans `offlineQueue` avec `clientId` unique comme pour les notes. La lecture des données déjà chargées reste possible hors ligne seulement si elle n'a pas été mise en cache (voir 1.1: pas de cache SW des données sociales): hors ligne, l'onglet Social affiche « Connexion requise ».

### 1.7 Modération minimale

- **Bloquer** un utilisateur (`Block`): supprime l'amitié, empêche toute nouvelle invitation entre les deux, masque dans les deux sens contenus et profils, retire les notifications de l'un envers l'autre. Aucune notification à la personne bloquée. Réversible (« Débloquer »; l'amitié n'est pas rétablie automatiquement).
- **Retirer un ami**: supprime la ligne `Friendship`, sans prévenir. Les contenus de l'ancien ami redeviennent invisibles immédiatement (les droits sont évalués à chaque lecture). Ses réponses restent attachées à vos avis mais deviennent invisibles pour vous.
- **Signaler** (`Report`) un message ou un avis: formulaire d'un champ « Pourquoi ? » (500 caractères). Effet immédiat côté signaleur: contenu masqué pour lui. Le signalement arrive chez l'administrateur = l'utilisateur dont l'e-mail est dans la variable d'environnement `ADMIN_EMAIL` (NOUVELLE variable, à ajouter à la documentation de déploiement; sans elle, l'écran des signalements n'existe pas et le signalement masque simplement le contenu). Écran `/social/admin` (liste paginée): « Masquer pour tous » (`hiddenAt`), « Ignorer ». Pas de bannissement automatique ni de file de modération: l'administrateur retire un ami ou désactive un compte à la main.
- **Supprimer** son propre contenu: toujours possible; un message qui a des réponses devient « Message supprimé » (conservé vide pour garder l'arborescence), sinon suppression réelle.
- **Éditer** son propre contenu: possible sans limite de temps; mention « modifié » avec l'heure; l'historique n'est pas conservé.

## 2. Vue d'ensemble des lots

Chaque lot est indépendant au sens où il peut être livré et utilisé seul; les dépendances sont listées. Numérotation de la demande; l'ORDRE RECOMMANDÉ de livraison est donné en 2.1.

| Lot | Contenu | Dépend de | Taille |
|---|---|---|---|
| 1 | Profil + amis par invitation + confidentialité | rien | L |
| 2 | Avis final partagé + réponses + notifications de base | 1, 4 | M |
| 3 | Discussions par chapitre (note + avis + réponses, anti-spoil, pastille) | 1, 4 | L |
| 4 | Spoilers: barre d'outils, rendu, option « tout l'avis » | rien | M |
| 5 | Condensé des notes de fin de livre (sans IA; IA facultative) | rien (mieux avec 3) | M (+S pour l'IA) |
| 6 | Fil d'actualité | 1 | M |
| 7 | Notifications (centre) et sondage léger | 1, 2 ou 3 | M |

### 2.1 Ordre recommandé (par valeur)

1. **Lot 1** (prérequis de tout: sans amis, rien n'est partageable).
2. **Lot 4** (spoilers): petit, autonome, et indispensable avant d'ouvrir le moindre champ de message partagé; réutilisable aussi dans l'avis privé.
3. **Lot 3** (discussions par chapitre): c'est la valeur centrale demandée. Il crée la table `Notification` et la pastille.
4. **Lot 2** (avis final partagé + réponses): réutilise `Comment`, `Notification` et le composant de message du lot 3.
5. **Lot 5** (condensé, version sans IA): alimente l'avis final; plus utile une fois les avis de chapitre en place.
6. **Lot 7** (centre de notifications + sondage): confort; le comptage de base est déjà livré avec le lot 3.
7. **Lot 6** (fil d'actualité): agréable, peu critique pour un duo.
8. **Lot 5 option IA**: tout à la fin, facultative.

Si le lot 3 est jugé trop gros, le scinder en 3a (modèle, route de lecture/écriture, droits, tests) et 3b (interface, pastille).

## 3. Lot 1: profil, amis par invitation, confidentialité

### 3.1 Décisions
- Identité sociale: un PSEUDO (`handle`) unique, facultatif tant que l'utilisateur n'a rien partagé; requis pour inviter, accepter, publier. Format `^[a-z0-9_]{3,24}$` (normalisé en minuscules), liste de noms réservés (`admin`, `me`, `api`…). Le `name` existant reste le nom affiché; sans nom, on affiche `@pseudo`.
- Description (`bio`): 200 caractères, texte brut, sans lien actif.
- Amitié par INVITATION UNIQUEMENT: pas d'annuaire. A crée un lien d'invitation; B l'ouvre (connecté) et accepte. Choix par défaut: lien à usage unique valable 7 jours, partagé par l'utilisateur lui-même (messagerie, SMS). Variante écartée par défaut: demande par saisie de pseudo (permet d'énumérer des pseudos).
- Si B n'a pas de compte: B s'inscrit d'abord avec `INVITE_CODE` (existant), puis ouvre le lien. Option future: un lien unique qui fait les deux.
- Après acceptation: écran « Partager mon activité (livres commencés, terminés) avec mes amis ? », bascule présentée désactivée par défaut dans les Réglages, mais proposée explicitement ici avec le bouton « Oui » / « Plus tard »; « Plus tard » laisse `activityVisibility = "private"`.
- Confidentialité par défaut: profil visible seulement des amis; activité privée; avis privés.

### 3.2 Photo de profil: stockage et traitement (choix par défaut)
- Pas de service externe. Pas de nouvelle dépendance. Stockage en BASE (table `Avatar`, colonne `Bytes`): quelques dizaines de Ko par utilisateur, sauvegardé avec la base (le guide de déploiement sauvegarde déjà la base), aucune gestion de fichiers/volumes. Alternative écartée par défaut: fichiers sur disque (`/data/avatars`), à préférer seulement si la base devient lourde ou si on passe sur PostgreSQL.
- Redimensionnement côté NAVIGATEUR avant envoi: `<input type="file" accept="image/*">` (iOS propose appareil photo ou photothèque), lecture via `createImageBitmap`, recadrage carré centré, mise à l'échelle 256 x 256 sur un `canvas`, export `canvas.toBlob("image/jpeg", 0.82)`. JPEG (et non WebP) car l'encodage WebP du canvas n'est pas fiable partout sur iOS (**[H]** à vérifier). Le ré-encodage retire les métadonnées EXIF (position GPS) automatiquement.
- Limites: fichier d'origine <= 10 Mo (refus avant lecture), envoi <= 120 Ko, corps de requête limité côté serveur AVANT lecture complète. Le serveur vérifie la signature JPEG (octets `FF D8 FF`), le type déclaré `image/jpeg` et la taille; il ne décode pas l'image.
- Service: `GET /api/avatar/[userId]`: session requise; autorisé pour soi-même et ses amis; 404 sinon. En-têtes: `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=86400`, `ETag`. L'URL porte `?v=<updatedAt>` pour invalider. Pas de SVG, pas de GIF.
- Sans photo: pastille d'initiales avec une couleur déduite d'une empreinte du pseudo (pas d'image).
- Suppression: `DELETE /api/profile/avatar` (ligne supprimée; cascade à la suppression du compte).

### 3.3 Données (diff Prisma exact)

```prisma
model User {
  // ... existant ...
  handle             String?   @unique
  bio                String?   // 200 caractères max (zod)
  activityVisibility String    @default("private") // private | friends

  avatar           Avatar?
  friendshipsLow   Friendship[] @relation("FriendLow")
  friendshipsHigh  Friendship[] @relation("FriendHigh")
  invitesSent      FriendInvite[]
  blocksMade       Block[]      @relation("BlockMaker")
  blocksReceived   Block[]      @relation("BlockTarget")
}

// Photo de profil (JPEG 256x256 recadré par le navigateur).
model Avatar {
  userId    String   @id
  mime      String   @default("image/jpeg")
  data      Bytes
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

// Amitié réciproque N-à-N. Une ligne par paire: userLowId < userHighId (ordre des identifiants), ce qui interdit les doublons A-B / B-A.
model Friendship {
  id            String    @id @default(cuid())
  userLowId     String
  userHighId    String
  requestedById String    // userLowId ou userHighId: qui a invité
  status        String    @default("accepted") // accepted (pending réservé à une future demande par pseudo)
  createdAt     DateTime  @default(now())
  userLow       User      @relation("FriendLow", fields: [userLowId], references: [id], onDelete: Cascade)
  userHigh      User      @relation("FriendHigh", fields: [userHighId], references: [id], onDelete: Cascade)

  @@unique([userLowId, userHighId])
  @@index([userHighId, status])
  @@index([userLowId, status])
}

// Jeton d'invitation. Seule l'empreinte SHA-256 est stockée (le lien contient le jeton, jamais conservé).
model FriendInvite {
  id        String    @id @default(cuid())
  inviterId String
  tokenHash String    @unique
  expiresAt DateTime
  usedAt    DateTime?
  usedById  String?
  createdAt DateTime  @default(now())
  inviter   User      @relation(fields: [inviterId], references: [id], onDelete: Cascade)

  @@index([inviterId, usedAt])
}

model Block {
  id        String   @id @default(cuid())
  blockerId String
  blockedId String
  createdAt DateTime @default(now())
  blocker   User     @relation("BlockMaker", fields: [blockerId], references: [id], onDelete: Cascade)
  blocked   User     @relation("BlockTarget", fields: [blockedId], references: [id], onDelete: Cascade)

  @@unique([blockerId, blockedId])
  @@index([blockedId])
}
```

Migration SQLite: `ALTER TABLE "User" ADD COLUMN "handle" TEXT; ... "bio" TEXT; ... "activityVisibility" TEXT NOT NULL DEFAULT 'private';` plus `CREATE TABLE` des quatre tables et `CREATE UNIQUE INDEX "User_handle_key" ON "User"("handle")`. Comme pour les chapitres: générer avec `prisma migrate dev --create-only`, jamais pendant que le serveur de dev verrouille le client.

### 3.4 Serveur

Toutes les routes: `auth()` -> 401, `isOtherUser` -> 401, zod -> 400, limites de débit (1.3), `Cache-Control: no-store`.
- `src/lib/social/access.ts`: `friendIdsOf(userId, client)` (amis acceptés moins blocages dans les deux sens), `areFriends(a, b)`, `isBlockedEitherWay(a, b)`, `orderPair(a, b)` (retourne `[low, high]`). Pures: `orderPair`, `normalizeHandle`, `isValidHandle`.
- `GET /api/profile`: mon profil. `PUT /api/profile` `{ handle?: string, name?: string(<=60), bio?: string(<=200) | null }`: unicité du pseudo (409 « Pseudo déjà pris »), réservés refusés.
- `PATCH /api/profile/privacy` `{ activityVisibility: "private" | "friends" }`.
- `POST /api/profile/avatar` (corps binaire, `Content-Type: image/jpeg`), `DELETE /api/profile/avatar`, `GET /api/avatar/[userId]`.
- `POST /api/friends/invite` -> crée un jeton aléatoire (32 octets, base64url), stocke l'empreinte, renvoie `{ url, expiresAt }` UNE fois (le jeton ne peut plus être relu). Refus si pseudo absent, si `MAX_ACTIVE_INVITES` atteint ou si `MAX_FRIENDS` atteint. `GET /api/friends/invite` liste mes invitations actives (sans jeton) et `DELETE /api/friends/invite/[id]` les révoque.
- `GET /api/friends/invite/preview?token=` : renvoie seulement `{ inviterHandle, inviterName }` si le jeton est valide, non expiré, non utilisé, sinon 404 (message unique, pas de distinction expiré/inexistant). Limité en débit (anti-devinette).
- `POST /api/friends/accept` `{ token }`: transaction: jeton valide, pas soi-même (400), pas déjà amis (200 idempotent), aucun blocage, plafonds respectés; crée `Friendship` (`orderPair`), marque `usedAt`. Réponse `{ friend }`.
- `GET /api/friends?cursor=` : amis (20 par page, tri pseudo), `DELETE /api/friends/[userId]`.
- `POST /api/blocks` `{ userId }`, `DELETE /api/blocks/[userId]`, `GET /api/blocks`.
- Page `/u/[handle]` (serveur): `notFound()` si non ami/bloqué/soi inconnu; contenu: photo, nom, pseudo, description, livres récents partagés (renseignés aux lots suivants).
- Export de données (`/api/export`): ajouter profil et liste d'amis de l'utilisateur lui-même, jamais les données d'autres comptes.

### 3.5 Interface (mobile)
- Onglet « Social » (barre basse) avec deux sous-onglets: « Amis » (liste, bouton « Inviter » 44 px) et plus tard « Fil ».
- Feuille « Inviter un proche »: bouton « Créer un lien », lien affiché + « Copier » + `navigator.share` si disponible (feuille de partage iOS), mention « Valable 7 jours, une seule personne ».
- Page `/invite/[token]`: connecté -> aperçu « X vous invite », boutons « Accepter » / « Refuser »; non connecté -> connexion puis retour.
- Profil (`/settings/profile` ou feuille): champ pseudo, nom, description avec compteur « 120/200 », photo ronde 80 px avec « Changer » (ouvre le sélecteur), « Supprimer la photo », bascule d'activité.
- Liste d'amis: ligne de 56 px minimum: photo 40 px, nom, `@pseudo`, menu « ⋯ » (Retirer, Bloquer) en feuille de 3 boutons.
- Accessibilité: pastille de photo `alt=""` si le nom est déjà dans le texte voisin, sinon `alt="Photo de X"`; compteur de caractères `aria-live="polite"` (annonce seulement à 90 %); erreurs `role="alert"`; confirmations de retrait via `confirm` ou feuille avec focus sur « Annuler ».

### 3.6 Tests (Vitest)
- `orderPair("b","a")` = `["a","b"]`; `normalizeHandle(" Brice_ ")` = `"brice_"`; `isValidHandle`: refuse `ab`, `a b`, 25 caractères, `admin`, majuscules non normalisées.
- Accepter une invitation: deux amis créés dans l'ordre canonique; rejouer = idempotent (une ligne); jeton expiré, utilisé, révoqué -> refus; s'inviter soi-même -> refus; bloqué -> refus; plafond d'amis -> refus.
- Jeton: en base, `tokenHash` seul; deux invitations -> deux jetons différents; l'empreinte du jeton fourni retrouve la ligne.
- `friendIdsOf`: exclut les blocs dans les deux sens; N amis (par ex. 3 comptes en réseau complet A-B, B-C, pas A-C) -> A ne voit pas C.
- Droits: un non-ami reçoit 404 sur `/u/[handle]` et sur `/api/avatar/[id]`; un ami reçoit 200; soi 200; un bloqué 404.
- Avatar: refus d'un corps non JPEG (signature), > 120 Ko, mauvais `Content-Type`; réponse avec `nosniff`.
- Débit: la 11e invitation en une heure -> 429.

### 3.7 Risques
- Énumération de pseudos: évitée (pas d'annuaire, prévisualisation seulement avec jeton valide, 404 uniforme).
- Fuite du lien d'invitation: usage unique + expiration 7 jours + révocation.
- Photos en base: gonflement limité (120 Ko x nombre d'utilisateurs); migration vers fichiers ou stockage objet si on passe sur PostgreSQL.
- Un pseudo est unique mondialement dans l'instance: collision rare à cette échelle, message clair.

## 4. Lot 4: spoilers (barre d'outils, rendu, option « tout l'avis »)

Livré avant les lots 2 et 3 car ils en dépendent. Utilisable aussi dans l'avis privé existant.

### 4.1 Syntaxe stockée (sûre)
- Marqueur `||texte||` dans le texte brut (convention de messagerie répandue; **[H]** non vérifiée par application). Le texte stocké reste du TEXTE BRUT. Aucun HTML n'est jamais accepté, interprété ni rendu: pas de `dangerouslySetInnerHTML`, pas de markdown, pas de liens automatiques en V1.
- Analyse par une fonction pure `parseSpoilers(text): Segment[]` (`src/lib/spoilers.ts`), `Segment = { kind: "text" | "spoiler"; value: string }`:
  - Un spoiler s'ouvre à `||` et se ferme au `||` suivant; le contenu est du texte (sauts de ligne autorisés, pas d'imbrication).
  - `||` non fermé -> traité comme texte littéral (aucun spoiler, aucune perte).
  - `||||` (vide) -> texte littéral vide ignoré, pas de pastille vide.
  - Échappement: `\|` produit un `|` littéral (permet d'écrire `\|\|` pour deux barres sans spoiler). Seule la séquence `\|` est interprétée; les autres barres obliques inverses restent telles quelles.
  - Plafond: 50 spoilers par texte (au-delà, le reste est du texte littéral) pour borner le coût de rendu.
- Fonctions pures associées: `toggleSpoiler(text, selStart, selEnd): { text, selStart, selEnd }` (entoure ou retire), `redactSpoilers(text, placeholder = "[spoiler]")` (pour aperçus, notifications, fil, exports de présentation, copier-coller sûr), `stripMarkers(text)`, `hasSpoilers(text)`, `toGoodreadsText` / `fromGoodreadsText` (voir 1.5).
- Validation serveur: le texte est un `string` borné; aucune autre transformation côté serveur que `trim`. Le serveur ne « nettoie » pas le HTML: il n'en accepte pas parce que le rendu n'en interprète pas (React échappe tout).

### 4.2 Barre d'outils `MessageField` (nouveau composant)
- `src/components/MessageField.tsx`: textarea + barre d'outils + compteur + aperçu. Remplace le textarea des avis (`ReviewEditor`), des avis de chapitre et des réponses.
- Barre `role="toolbar" aria-label="Mise en forme du message"` placée AU-DESSUS du champ (donc au-dessus du clavier dans la feuille). Boutons de 44 px:
  - « Spoiler » (icône œil barré + texte visible sous 360 px, pas d'icône seule): entoure la sélection par `||...||`. Sans sélection: insère `||||` et place le curseur au milieu. Si la sélection (ou le curseur) est déjà dans un spoiler: retire les marqueurs (bascule). `aria-pressed` reflète « le curseur est dans un spoiler ».
  - « Aperçu » (bascule `aria-pressed`): affiche le rendu final avec les spoilers masqués, pour vérifier.
  - Case « Tout l'avis est un spoiler » (`spoilerAll`), sous le champ.
- Pas de raccourci clavier imposé en V1 (les combinaisons évidentes entrent en conflit avec les navigateurs et les claviers AZERTY avec AltGr). Les boutons sont atteignables au clavier (ordre de tabulation: barre, champ). Option plus tard: raccourci `Ctrl/Cmd+Maj+H`.
- Sélection sur mobile: les boutons doivent empêcher la perte de sélection (`onPointerDown={e => e.preventDefault()}`) et rendre le focus au champ après action; utiliser `setRangeText` puis un évènement `input` pour que React voie la valeur. Limite connue: l'historique d'annulation natif du champ est perdu après une action de la barre (acceptable; le brouillon est conservé).
- Compteur de caractères avec limite du type de message; brouillon automatique (clé `localStorage` par utilisateur et par cible).
- Annonces: `role="status"` « Passage masqué » / « Passage démasqué ».

### 4.3 Rendu `SpoilerText` (nouveau composant)
- `src/components/SpoilerText.tsx`: reçoit `text`, `revealAll?` ; affiche les segments; chaque spoiler est un `<button type="button">` flouté:
  - Masqué: le vrai texte N'EST PAS dans le DOM accessible: le bouton contient un libellé « Spoiler masqué » (visible) et le texte réel est rendu seulement une fois révélé (état local `revealed`), ce qui évite la lecture par lecteur d'écran, la copie et le flou contournable. Largeur du bouton proportionnelle à la longueur (`ch`), flou/hachures en fond, bordure pointillée (pas seulement la couleur).
  - Attributs: `aria-expanded={revealed}`, `aria-label="Spoiler masqué, activer pour révéler"`; une fois révélé: le texte apparaît dans un `<span>`, le bouton reste un bouton « Masquer à nouveau » (même zone, 44 px de haut minimum au toucher: padding vertical).
  - Focus visible; `Entrée`/`Espace` révèlent; le focus reste sur le bouton.
  - Mouvement: aucune animation si `prefers-reduced-motion`.
- Révélation automatique: si le lecteur a terminé le livre (statut « lu »), `revealAll` est vrai par défaut pour les passages marqués, SAUF pour `spoilerAll`, dont la règle est donnée en 4.4. Choix par défaut: le lecteur qui a terminé voit les spoilers masqués quand même mais révélables en un tap (un tap « Tout révéler » en tête de message).
- Rendu en texte React (échappé): aucune interprétation HTML. Les sauts de ligne sont conservés par `white-space: pre-wrap`.
- Pastille de contexte (« contient des spoilers »): affichée en tête d'un message quand `hasSpoilers` ou `spoilerAll`.

### 4.4 « Tout l'avis est un spoiler »
- Champ `spoilerAll Boolean @default(false)` sur `Review`, `ChapterReview` et `Comment` (voir diffs des lots 2 et 3; ce lot ajoute seulement celui de `Review`).
- Rendu: texte entièrement replié derrière un bouton « Cet avis contient des spoilers: afficher » (même mécanique que 4.3); la note en étoiles reste visible.
- Règle: pour un lecteur qui n'a pas terminé le livre, un avis `spoilerAll` reste replié et le serveur n'envoie pas le texte (même sur `reveal`); le lecteur peut « révéler » seulement après avoir terminé (statut « lu »).

### 4.5 Diff Prisma
```prisma
model Review {
  // ... existant ...
  spoilerAll Boolean @default(false)
}
```
Migration: `ALTER TABLE "Review" ADD COLUMN "spoilerAll" BOOLEAN NOT NULL DEFAULT false;`
L'avis privé existant n'est pas modifié (textes anciens sans marqueurs restent intacts; un texte contenant déjà `||` par hasard est affiché comme avant si non fermé; sinon masqué, risque faible et signalé en 4.7).

### 4.6 Tests (Vitest)
- `parseSpoilers`: `"a ||b|| c"` -> 3 segments; `"a ||b"` -> texte littéral entier; `"||||"` -> aucun spoiler; `"||a|| ||b||"` -> 2 spoilers; `"\\|\\|a"` (c.-à-d. `\|\|a`) -> `||a` littéral sans spoiler; 51 spoilers -> les 50 premiers; multi-lignes; texte avec `<script>` -> reste un texte (le rendu l'échappe).
- `toggleSpoiler`: sélection simple -> entoure; sélection vide -> `||||` curseur au milieu; sélection déjà dans un spoiler -> retire; sélection qui chevauche deux spoilers -> fusion sans marqueur orphelin.
- `redactSpoilers("a ||b|| c")` -> `"a [spoiler] c"`; `stripMarkers`.
- `toGoodreadsText` / `fromGoodreadsText`: aller-retour identique pour 0, 1, 2 spoilers; texte sans marqueur inchangé (ne casse pas l'avis existant); comparaison `sameText` appliquée sur la forme convertie.
- Rendu (si l'infrastructure de test de composants existe, sinon vérification manuelle): masqué -> le texte réel est absent du DOM; clic -> présent; `aria-expanded` bascule; `hasSpoilers` -> pastille de contexte.
- Sécurité: `<img src=x onerror=alert(1)>` saisi dans un avis -> affiché en texte, aucun élément `img` créé.

### 4.7 Risques
- Texte déjà saisi avec `||` involontaire (très rare): visualisé comme spoiler; l'aperçu et la bascule permettent de corriger.
- Goodreads: conversion à valider à la main avant activation (1.5).
- Perte de sélection sur iOS lors du tap sur la barre: couvert par `preventDefault` au `pointerdown`; à vérifier sur un vrai iPhone.
- Lecteur d'écran: vérifier avec VoiceOver (iOS) que le bouton annonce « Spoiler masqué » et que le texte réel n'est pas lu.

Taille: M.

## 5. Lot 3: discussions par chapitre

### 5.1 Comportement
- Dans le panneau d'un chapitre (`ChapterPanel`, ouvert depuis le carré), nouvelle section « Discussion » sous « Notes du chapitre ». Trois zones, dans l'ordre:
  1. **Mon avis du chapitre**: note en étoiles (facultative, quarts d'étoile comme `Review`) + texte (facultatif; au moins l'un des deux). Les étoiles et le texte sont BROUILLON (`visibility = "private"`) jusqu'à « Publier aux amis ». Après publication, bouton « Retirer de la discussion » (repasse en privé, les réponses sont conservées mais invisibles).
  2. **L'avis de chaque ami** (publié, chapitre lu par moi): carte avec photo, nom, étoiles, texte (spoilers masqués), date, boutons « Répondre » et « ⋯ ».
  3. **Réponses**: fil sous chaque avis, une couche d'indentation seulement (réponse à un avis ou à une réponse = même niveau, avec mention `@pseudo` du destinataire pour clarté). Affichage des 3 dernières réponses + « Voir les N autres » (pagination 20).
- Un ami n'a qu'un avis par chapitre et par livre (modifiable). Les réponses sont illimitées dans les bornes de débit.
- Écrire un avis de chapitre exige d'avoir lu ce chapitre (`ChapterRead`) ou d'avoir terminé le livre (sinon 409 « Marquez d'abord ce chapitre comme lu. »).
- Chapitre verrouillé ou non lu: voir 1.2 (aucun contenu ni décompte, message fixe).
- Note moyenne du groupe sur le carré: non. Pas de statistique sociale dans les carrés.
- Pastille de non-lus: voir 5.5.
- Le lien avec « Mes notes » (privées): inchangé. Un bouton « Partir de ma note » (facultatif) insère le texte d'une note du chapitre dans le champ d'avis, que l'utilisateur modifie avant publication (jamais de partage automatique d'une note).

### 5.2 Données (diff Prisma exact)

```prisma
model User {
  // ... lot 1 ...
  chapterReviews ChapterReview[]
  comments       Comment[]
  notifications  Notification[] @relation("NotifRecipient")
  notificationsSent Notification[] @relation("NotifActor")
}

model Book {
  // ... existant ...
  chapterReviews ChapterReview[]
}

// Avis (note + texte) sur UN chapitre, par utilisateur.
model ChapterReview {
  id         String   @id @default(cuid())
  userId     String
  bookId     String
  chapter    Int      // >= 1, <= MAX_CHAPTERS (numérotation de l'exemplaire de l'auteur)
  rating     Float?   // 0,25..5
  content    String   @default("")
  spoilerAll Boolean  @default(false)
  visibility String   @default("private") // private (brouillon) | friends
  hiddenAt   DateTime? // masqué par l'administrateur
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book       Book     @relation(fields: [bookId], references: [id], onDelete: Cascade)
  comments   Comment[]

  @@unique([userId, bookId, chapter])
  @@index([bookId, chapter, visibility])
}

// Réponse. Cible: un avis final OU un avis de chapitre (exactement l'un des deux, vérifié par le code).
model Comment {
  id              String   @id @default(cuid())
  authorId        String
  reviewId        String?
  chapterReviewId String?
  parentId        String?  // réponse à une autre réponse (une seule couche d'affichage)
  content         String   // <= 2000
  spoilerAll      Boolean  @default(false)
  hiddenAt        DateTime?
  deletedAt       DateTime? // supprimé mais conservé s'il a des réponses
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  author          User     @relation(fields: [authorId], references: [id], onDelete: Cascade)
  review          Review?        @relation(fields: [reviewId], references: [id], onDelete: Cascade)
  chapterReview   ChapterReview? @relation(fields: [chapterReviewId], references: [id], onDelete: Cascade)
  parent          Comment?  @relation("Replies", fields: [parentId], references: [id], onDelete: Cascade)
  replies         Comment[] @relation("Replies")

  @@index([chapterReviewId, createdAt])
  @@index([reviewId, createdAt])
  @@index([parentId])
  @@index([authorId, createdAt])
}

model Review {
  // ... existant + lot 4 ...
  comments Comment[]
  @@index([bookId, visibility])
}

// Notification d'un événement social pour un destinataire. Créée à l'écriture, FILTRÉE à la lecture selon les droits du moment.
model Notification {
  id              String    @id @default(cuid())
  userId          String    // destinataire
  actorId         String
  kind            String    // chapter_review | chapter_comment | review_comment
  bookId          String
  chapter         Int?
  chapterReviewId String?
  reviewId        String?
  commentId       String?
  createdAt       DateTime  @default(now())
  readAt          DateTime?
  user            User      @relation("NotifRecipient", fields: [userId], references: [id], onDelete: Cascade)
  actor           User      @relation("NotifActor", fields: [actorId], references: [id], onDelete: Cascade)

  @@index([userId, readAt, createdAt])
  @@index([userId, bookId, chapter])
}
```

Notes:
- Cascade: supprimer un avis supprime ses réponses; supprimer un compte supprime ses contenus et notifications.
- Cible exclusive de `Comment` (reviewId XOR chapterReviewId): vérifiée dans le module de création (zod + test), SQLite sans contrainte CHECK dans Prisma.
- `Notification.chapter` = numéro du chapitre dans la numérotation de l'AUTEUR; le filtre de lecture compare au `ChapterRead` du destinataire.
- Pas de clé étrangère vers `ChapterRead` (même raison que les notes: cas limites). Pas de colonne de décompte stockée: tout est calculé.
- Index attendu pour les chapitres: `ChapterRead(userId, bookId)` existe déjà.
- Migration SQLite: trois `CREATE TABLE` (`ChapterReview`, `Comment`, `Notification`), `ALTER TABLE "Review"` n'ajoute rien de plus que le lot 4 (la relation `comments` n'est pas une colonne), index correspondants.

### 5.3 Serveur

Module `src/lib/social/chapterThreads.ts`:
- Pures (testables sans base): `canSeeChapterThread({ friends, blocked, viewerReadChapters: number[], viewerFinished, chapter }): boolean`; `threadVisibility(...)`.
- `listChapterThread(viewerId, bookId, chapter, { cursor })`: lit `ChapterRead` et statut du lecteur, vérifie la règle 1.2; si refus -> `{ visible: false }` (aucune donnée); sinon avis des amis visibles (`visibility = "friends"`, `hiddenAt` nul, auteurs dans `friendIdsOf`, hors signalés par le lecteur), avec réponses, auteurs, `authorTotal`.
- `saveMyChapterReview(userId, bookId, chapter, { rating, content, spoilerAll })`: upsert (brouillon).
- `setChapterReviewVisibility(userId, bookId, chapter, "private" | "friends")`: à `friends`, crée les notifications `chapter_review` pour chaque ami (un par ami, borné par `MAX_FRIENDS`).
- `addComment(userId, target, { content, parentId?, spoilerAll })`: vérifie que l'auteur de la réponse VOIT la cible (même règle de lecture), puis crée la réponse et les notifications pour: l'auteur de l'avis (si différent), l'auteur du parent, et les autres participants du fil (dédoublonnés, jamais l'auteur de la réponse, jamais un destinataire qui ne voit pas encore le chapitre... voir filtre de lecture).
- `editComment`, `deleteComment` (supprime vraiment s'il n'a pas de réponses, sinon `deletedAt` et contenu vidé), `reportComment`.
- `getChapterUnread(userId, bookId)`: `Record<number, number>` = notifications non lues du lecteur, `kind` dans (`chapter_review`, `chapter_comment`), pour des chapitres que le lecteur a LUS (ou livre terminé), non bloquées. Requête: lire les `Notification` non lues du livre, intersecter avec l'ensemble `ChapterRead` du lecteur, grouper par chapitre. Un chapitre non lu ne compte jamais (la pastille ne trahit rien).
- `markChapterThreadRead(userId, bookId, chapter)`: met `readAt = now` sur les notifications correspondantes (appelée par l'interface après affichage de la discussion, pas par un GET).
- Routes (session, `isOtherUser`, zod, 401/400/404, débit 1.3):
  - `GET /api/chapter-reviews?ref=&chapter=&cursor=` -> `{ visible, mine, items, nextCursor }`.
  - `PUT /api/chapter-reviews` `{ ref, chapter, rating, content, spoilerAll }` (brouillon).
  - `PATCH /api/chapter-reviews` `{ ref, chapter, visibility }`.
  - `DELETE /api/chapter-reviews?ref=&chapter=` (mon avis et ses réponses).
  - `POST /api/comments` `{ target: { type: "chapterReview" | "review", id }, parentId?, content, spoilerAll }`, `PATCH /api/comments/[id]`, `DELETE /api/comments/[id]`, `POST /api/comments/[id]/report`.
  - `POST /api/notifications/read` `{ bookId, chapter }`.
- La page fiche du livre charge `getChapterUnread` côté serveur et passe `unread` à `ChapterGrid` (prop déjà prévue); aucune requête client supplémentaire au premier rendu. Après une publication ou une réponse: `router.refresh()`.
- Réutilisation de `ensureBook(ref)` pour le livre (503 si fournisseur en panne, 404 introuvable).

### 5.4 Interface (mobile)
- Dans `ChapterPanel`, bouton « Discussion (3) » (le nombre = avis visibles d'amis, calculé uniquement si le chapitre est lu) ouvrant une `BottomSheet` plein écran « Chapitre 3 · Discussion »:
  - En-tête: titre du chapitre, nom du livre, bouton « Fermer ».
  - Zone « Mon avis »: étoiles 44 px (même composant que l'avis final), `MessageField` (lot 4), bouton principal « Publier aux amis » (devient « Mettre à jour »), lien « Garder en brouillon privé ».
  - Liste des avis des amis (cartes une colonne).
  - Champ de réponse: bouton « Répondre » sur une carte ouvre une feuille bas d'écran avec le `MessageField`, la mention du destinataire, bouton « Envoyer ».
- Pastille: `ChapterGrid` reçoit `unread` (alimenté); `UnreadBadge` s'affiche sur le carré; `rowLabel` l'annonce déjà (« 4 messages non lus »). La pastille disparaît à l'ouverture de la discussion (`markChapterThreadRead`).
- État vide: « Aucun ami n'a encore publié d'avis sur ce chapitre. » (affiché seulement si le chapitre est lu). Sans ami: « Invitez un proche pour discuter. » + lien vers le lot 1.
- Chapitre verrouillé/non lu: panneau existant inchangé (verrou) ou message fixe 1.2.
- Accessibilité: feuille avec `role="dialog"`, titre `aria-labelledby`; étoiles `radiogroup` avec libellés « 3,5 sur 5 »; liste des avis `<ol>` avec `aria-label="Avis des amis sur le chapitre 3"`; focus à l'ouverture sur le titre; focus de retour au bouton déclencheur; messages d'état `role="status"` (« Avis publié », « Réponse envoyée »); jamais d'information par la seule couleur (pastille avec nombre).
- Anti-spoil côté interface: aucun aperçu de contenu dans la liste des chapitres, titres ou `aria-label`.

### 5.5 Tests (Vitest)
Pures:
- `canSeeChapterThread`: ami + chapitre lu -> vrai; ami + chapitre non lu -> faux; ami + chapitre c-1 lu seulement (c déverrouillé mais non lu) -> faux; ami + livre terminé -> vrai; non-ami -> faux; bloqué -> faux; viewer sans total de chapitres et livre non terminé -> faux.
Base de données (modèle de `syncOps.test.ts`):
- Un tiers non ami ne voit JAMAIS un avis de chapitre ni une réponse, même avec l'identifiant exact (404).
- Un ami sans `ChapterRead` pour ce chapitre reçoit `visible: false` et aucune donnée (ni nombre ni auteur).
- Un ami qui marque le chapitre comme lu voit l'avis publié; un avis resté `private` n'est vu de personne.
- Un utilisateur qui démarque le chapitre ne voit plus la discussion.
- `addComment` refusé si l'auteur de la réponse ne voit pas la cible (403/404), ou si la cible est dans un autre livre/chapitre; cible exclusive (deux cibles -> 400).
- `getChapterUnread`: une réponse reçue sur un chapitre non lu ne compte pas; elle compte (et apparaît) après lecture du chapitre; ses propres réponses ne comptent jamais; `markChapterThreadRead` remet à zéro.
- Blocage: après blocage, contenus et notifications de l'autre disparaissent des lectures.
- Réponse supprimée avec enfants -> `deletedAt`, contenu vidé, enfants conservés; sans enfants -> suppression réelle.
- Débit: la 31e publication en une minute -> 429.
- Réseau de 3 amis (A-B, B-C): C ne voit pas les contenus de A, A non plus ceux de C.
- Compatibilité: `Notification` ne contient jamais de texte d'avis (assertion sur les colonnes).

### 5.6 Risques
- Numérotation différente entre éditions: avertissement affiché (1.2); jamais de correspondance automatique.
- Fuite par comptage: aucune (décompte calculé après filtre de lecture).
- Notifications créées pour un chapitre que le destinataire n'a pas lu: stockées mais invisibles, puis apparaissent à la lecture (comportement voulu, testé).
- Taille de la feuille sur iPhone avec clavier: tester sur appareil réel (`visualViewport`).
- `ChapterReview` supprimé en cascade avec le livre ou le compte: conforme au comportement des autres modèles.

Taille: L.

## 6. Lot 2: avis final partagé et réponses

### 6.1 Comportement
- Dans `ReviewEditor` (section « Mon avis »), nouveau bloc « Partage »:
  - Interrupteur « Partager cet avis avec mes amis » (`visibility`: `private` / `friends`), désactivé tant que l'utilisateur n'a pas de pseudo (message + lien vers le profil).
  - Case « Tout l'avis est un spoiler » (lot 4).
  - Bouton « Enregistrer » inchangé (l'enregistrement du texte et de la note continue d'aller en file Goodreads comme avant); bouton séparé « Partager » / « Ne plus partager » (appel distinct, voir 6.3).
  - Mention: « Votre avis reste synchronisé avec Goodreads comme avant. Le partage n'envoie rien à Goodreads. »
  - Le partage exige un avis enregistré (texte ou note).
- Sur la fiche du livre, section « Avis de mes amis » (sous « Mon avis »): une carte par ami ayant partagé un avis sur ce livre: photo, nom, étoiles, texte replié (règle 1.2: texte envoyé seulement si livre terminé, sinon « Lire l'avis (peut contenir des spoilers) »), date, « Répondre », « ⋯ ». Pagination 20.
- Réponses: mêmes règles que le lot 3 (`Comment` avec `reviewId`), fil à une couche, notifications `review_comment` à l'auteur et aux participants.
- Avis modifié après partage: les amis voient la nouvelle version; mention « modifié ». Les notifications ne sont pas renvoyées à chaque modification (seulement au premier partage).
- Notification au premier partage: type `review_shared` (aux amis qui ont le livre en cours ou terminé? Choix par défaut: à tous les amis, une seule ligne, sans texte).
- Dépublier: les réponses sont conservées mais invisibles; republier les rend visibles.

### 6.2 Données
Aucun nouveau modèle: `Review.visibility`, `Review.spoilerAll` (lot 4), `Comment.reviewId` (lot 3), `Notification` (lot 3). Ajouter à `Notification.kind` la valeur `review_shared`. Ajouter `sharedAt DateTime?` à `Review` (première publication; sert à n'envoyer la notification et l'événement du fil qu'une fois):
```prisma
model Review {
  // ... existant ...
  sharedAt DateTime?
}
```
Migration: `ALTER TABLE "Review" ADD COLUMN "sharedAt" DATETIME;`.

### 6.3 Serveur
- `PUT /api/reviews` inchangé (aucune écriture de `visibility`). C'est ce qui garantit que la file hors ligne, la synchro Goodreads et l'import ne touchent jamais le partage.
- `PATCH /api/reviews/share` `{ ref, visibility: "private" | "friends", spoilerAll?: boolean }`: en ligne seulement; 404 si pas d'avis; 409 si l'avis est vide; met `sharedAt` à la première publication; crée les notifications `review_shared` une seule fois.
- `GET /api/reviews/friends?ref=&cursor=&reveal=` -> avis visibles des amis: `visibility = "friends"`, auteurs dans `friendIdsOf`, hors signalés. Le texte n'est inclus que si le lecteur a terminé le livre ou si `reveal=1` (et `spoilerAll` faux ou livre terminé).
- Réponses: `POST /api/comments` (lot 3) avec `target.type = "review"`; droit: l'auteur de la réponse doit voir l'avis (ami + partagé + non bloqué); il n'est pas obligé d'avoir terminé le livre pour répondre, mais ne voit le texte que selon 1.2.
- `saveReview`: garde de suppression (1.5).
- DTO: `FriendReviewDTO = { id, author: { id, handle, name, hasAvatar, avatarVersion }, rating, content: string | null, locked: boolean, spoilerAll, updatedAt, commentCount }`.

### 6.4 Interface (mobile)
- `ReviewEditor`: bloc « Partage » en une colonne, interrupteur 44 px (`role="switch" aria-checked`), libellé explicite de l'état courant (« Partagé avec 3 amis » / « Privé »).
- « Avis de mes amis »: cartes empilées; « Répondre » ouvre la `BottomSheet`; fil de réponses sous la carte (3 dernières + « Voir les N autres »).
- Texte replié: bouton pleine largeur « Lire l'avis (peut contenir des spoilers) » (44 px), état `aria-expanded`.
- Accessibilité: étoiles en lecture seule avec `aria-label="Note de X: 4 sur 5"`; interrupteur annoncé avec son état; confirmation `role="status"` « Avis partagé ».

### 6.5 Tests
- Un tiers non ami ne voit jamais un avis `private` ni un `friends` d'un autre; un ami ne voit pas un avis `private`; un avis `friends` est vu des seuls amis; blocage -> invisible.
- `PUT /api/reviews` ne modifie jamais `visibility` (avant/après identiques); l'import Goodreads (fonction d'ingestion) ne modifie jamais `visibility` ni `spoilerAll` sur un avis existant.
- `saveReview` avec contenu vide et réponses existantes: la ligne est conservée, `visibility` repasse `private`; sans réponse: supprimée (comportement actuel).
- Lecteur n'ayant pas terminé le livre: `content === null` et `locked === true` sans `reveal`; avec `reveal=1` le texte est fourni sauf `spoilerAll`; livre terminé: texte fourni.
- Réponse sur un avis non visible -> 404.
- `sharedAt` posé une seule fois; deux « Partager » successifs ne dupliquent pas les notifications.
- Régression Goodreads: la file `SyncOp` est inchangée après un partage (aucune ligne créée).

### 6.6 Risques
- Spoil involontaire d'un avis final pour un ami qui n'a pas fini le livre: couvert par le repli par défaut.
- Avis modifié par la synchro Goodreads alors que partagé: les amis voient le nouveau texte (comportement voulu, documenté dans l'interface).
- Conversion des marqueurs spoiler à l'envoi Goodreads (1.5).

Taille: M.

## 7. Lot 5: condensé des notes de lecture en fin de livre

### 7.1 Objectif et principe
À la fin du livre, aider à écrire l'avis final en rassemblant ses propres matériaux: notes, citations, notes et avis par chapitre. Le condensé est TOUJOURS un brouillon inséré dans l'éditeur d'avis, jamais enregistré, partagé ni envoyé à Goodreads automatiquement. Aucune IA n'est requise.

Affichage: dans la section « Récap de mes chapitres » (existante, `ChapterRecap`) ou dans `ReviewEditor`, bouton « Préparer mon avis » quand le statut est « lu » et qu'il existe au moins une note, une citation, ou un avis de chapitre.

### 7.2 Options (sans IA, par défaut)

**Option A. Assemblage structuré (par défaut, déterministe).** Fonction pure `buildCondense(input): Condense` dans `src/lib/condense.ts`:
- Entrée: `chapters: { chapter, title, rating?, review?, notes: { content, isQuote, page }[] }[]`, `finalRating?`.
- Sortie: `{ perChapter, average, best, worst, quotes, text }`.
- Contenu du texte produit: par chapitre (titre ou « Chapitre k »), mon avis de chapitre puis mes notes; une section « Citations » (toutes les notes `isQuote`, avec la page); une ligne de synthèse « Note moyenne de mes chapitres: 3,8/5; chapitre le mieux noté: 7; le moins bien noté: 2 ».
- Réutilise `buildRecap` / `recapToText` pour la partie notes (étendre plutôt que dupliquer).
- Les marqueurs de spoiler présents dans les textes sont conservés.

**Option B. Gabarit guidé (recommandée pour rédiger).** Formulaire court en feuille: « Ce que j'ai aimé », « Ce que je n'ai pas aimé », « Chapitre marquant » (sélecteur pré-rempli avec le chapitre le mieux noté, à défaut celui qui a le plus de notes, et dont l'avis ou les notes s'affichent), « Citation à garder » (sélecteur parmi mes citations), « Je le recommande à… ». `composeFromTemplate(answers): string` assemble un texte avec intertitres simples; chaque champ vide est omis. Le résultat est inséré dans l'éditeur d'avis.

**Option C. Note suggérée.** `suggestRating(chapterRatings): number | null`: moyenne arrondie au quart d'étoile (0,25..5), affichée comme SUGGESTION (« Vos notes de chapitres donnent environ 3,75 »), jamais appliquée seule.

**Option D. Extraction heuristique.** Sélection des « moments forts » sans IA: chapitre le mieux noté, notes les plus longues, citations; `pickHighlights(input, max = 5)`. Sert à pré-remplir A et B.

**Option E. Aide par IA (facultative, désactivée par défaut).**
- Principe: un bouton « Rédiger un brouillon avec l'IA » dans la feuille « Préparer mon avis », visible uniquement si le serveur est configuré (`ANTHROPIC_API_KEY` présente) ET si l'utilisateur a activé « Aide par IA » dans ses réglages.
- Appel serveur `POST /api/review/condense` `{ ref, mode: "summary" | "review-draft" }`: la clé reste côté serveur (jamais envoyée au navigateur, jamais journalisée). Le serveur construit l'entrée à partir des notes et avis de chapitre de l'utilisateur, appelle l'API Claude, renvoie un texte. Aucune sauvegarde du résultat ni de l'entrée côté serveur.
- Envoi à la demande uniquement: avant l'envoi, la feuille affiche exactement ce qui sera envoyé (« 14 notes, 3 avis de chapitre, environ 3 200 caractères ») avec bouton « Envoyer à l'IA » et « Annuler ». Rien n'est envoyé au simple affichage.
- Modèle: `claude-haiku-5-5` par défaut (tâche simple, rapide, économique); `claude-sonnet-5-5` en option « meilleure qualité » (réglage serveur `CONDENSE_MODEL`). Les identifiants de modèles ci-dessus sont ceux demandés pour cette étude; les confirmer dans la documentation Anthropic au moment de l'implémentation, car ils changent.
- Coût: un appel traite quelques milliers de jetons en entrée et quelques centaines en sortie (**ordre de grandeur, hypothèse**); le coût exact dépend de la grille tarifaire en vigueur, à vérifier dans la documentation officielle avant mise en service. Garde-fous: 5 appels par jour et par utilisateur (débit), plafond de 30 000 caractères d'entrée (tronquer par chapitres les plus anciens avec avertissement), délai d'attente de 30 s, erreurs claires (« Service indisponible, utilisez le gabarit »).
- Confidentialité: les notes de l'utilisateur quittent le serveur vers un fournisseur tiers. Le dire explicitement dans l'écran d'activation (« Vos notes seront envoyées à Anthropic pour produire le brouillon »). Ne jamais envoyer: avis des AMIS, réponses, e-mail, noms d'amis, notes d'autres livres. Les politiques de conservation et d'usage des données de l'API sont à vérifier sur les conditions du fournisseur avant activation (**à vérifier**, non reprises de mémoire).
- Les passages marqués spoiler sont ses propres notes: ils peuvent être envoyés; le résultat est un brouillon à relire (bandeau « Brouillon généré, à relire et corriger »).
- Consigne donnée au modèle: ne rien inventer qui ne figure pas dans les notes; rester dans la langue de l'utilisateur (français); ne pas citer de passage non fourni; signaler quand les notes sont insuffisantes.

### 7.3 Recommandation par défaut
Livrer A + B + C (+ D pour pré-remplir) SANS IA. Garder E derrière deux conditions (clé serveur + activation par l'utilisateur) et ne la développer qu'après usage réel des options A et B. Si l'IA est ajoutée: `claude-haiku-5-5` par défaut.

### 7.4 Données
Aucune table nouvelle. (Option: `Review.draftSource` inutile.) Réutilise `ReadingNote`, `ChapterReview`, `BookChapters.titles`.

### 7.5 Serveur et interface
- Fonctions pures: `src/lib/condense.ts` (`buildCondense`, `composeFromTemplate`, `suggestRating`, `pickHighlights`).
- Lecture des données: fonction `loadCondenseInput(userId, bookId)` (notes de l'utilisateur, avis de chapitre de l'utilisateur, titres).
- Route IA seulement pour l'option E.
- Interface mobile: feuille « Préparer mon avis » à deux onglets (« Assembler mes notes », « Guidé »), bouton « Insérer dans mon avis » qui ajoute au contenu actuel (comme `notesText()` aujourd'hui) sans écraser sans confirmation; compteur de caractères; aperçu.
- Accessibilité: onglets avec `role="tablist"`, feuille `BottomSheet`, résultats annoncés `role="status"`.

### 7.6 Tests
- `buildCondense`: aucun chapitre -> texte vide; tri numérique (chapitre 10 après 2); moyenne et extrêmes (ex. notes 4, 2, 5 -> moyenne 3,67; mieux noté 3e; moins bien noté 2e); citations avec page; marqueurs de spoiler conservés.
- `suggestRating`: [4,4,5] -> 4,25 (quart d'étoile); aucune note -> `null`.
- `composeFromTemplate`: champs vides omis; ordre fixe; texte stable pour un exemple.
- `pickHighlights`: déterministe, au plus `max` éléments, égalités départagées par chapitre croissant.
- Route IA (si livrée): refus sans clé, sans activation, au-delà du débit; entrée tronquée au plafond; la clé n'apparaît jamais dans la réponse ni dans les journaux (test sur un module de journal simulé); l'appel est simulé (aucun appel réseau réel en test).

### 7.7 Risques
- Qualité des notes d'entrée: un condensé sans notes est vide; message guidé (« Ajoutez des notes pendant la lecture »).
- IA: coût, confidentialité, hallucinations (limité par la consigne et le brouillon à relire), dépendance fournisseur: raison pour laquelle elle est facultative et en dernier.

Taille: M (A+B+C+D), +S (E).

## 8. Lot 7: temps réel, notifications

### 8.1 Choix par défaut: sondage léger (polling)
- Recommandation: PAS de SSE ni WebSocket en V1. Raisons: serveur unique SQLite (pas de diffusion entre instances), connexions longues coûteuses sur un petit serveur et derrière un proxy HTTPS, la PWA iOS est suspendue en arrière-plan (la connexion tombe de toute façon), volume d'échanges très faible (quelques messages par jour).
- `GET /api/social/pulse` -> `{ unread: number, latest: string | null }` (nombre de notifications non lues visibles + horodatage de la plus récente), avec `ETag` / `If-None-Match` (réponse 304 vide). Une requête SQL légère (index `[userId, readAt, createdAt]`) filtrée par les droits de 1.2.
- Client `useSocialPulse` (un seul, dans la barre basse): intervalle 45 s quand l'onglet est visible et en ligne, arrêt quand masqué, rappel immédiat à `visibilitychange` (retour au premier plan), à `online`, après une publication. Recul exponentiel jusqu'à 5 min en cas d'erreur. Débit serveur 60 requêtes/min par utilisateur.
- Dans une feuille de discussion ouverte: rechargement de la liste toutes les 30 s (même mécanique), ou à la demande (« Nouveaux messages » bouton).
- Évolution possible (hors périmètre): SSE si l'on passe un jour à plusieurs utilisateurs actifs simultanément et un serveur adapté; notifications push web (PWA iOS 16.4+ **[H]**, clés VAPID, abonnement stocké): à évaluer plus tard, jamais avec du texte d'avis dans la charge utile.

### 8.2 Centre de notifications
- Page `/social/notifications` (aussi une feuille depuis la cloche): liste paginée (20), regroupée par livre: « X a publié un avis sur le chapitre 3 de Titre », « X a répondu à votre avis », « X a partagé son avis sur Titre ». Aucun extrait de texte. Un tap ouvre le bon chapitre ou la bonne carte et marque lu.
- « Tout marquer comme lu » (`POST /api/notifications/read` `{ all: true }`).
- Filtre de lecture identique à `getChapterUnread`: les notifications de chapitres non lus restent masquées jusqu'à lecture.
- Nettoyage: suppression des notifications lues de plus de 90 jours, exécutée de façon opportuniste (à la lecture de la liste), jamais en tâche planifiée.
- Pastille globale sur l'onglet Social: `UnreadBadge` avec `unread` du pulse; pastille de chapitre: lot 3.
- Réglages: « Notifications » -> interrupteurs par type (avis de chapitre, réponses, partage d'avis), tous activés; activer/désactiver ne supprime pas les lignes, filtre à la lecture.

### 8.3 Données
Aucune table nouvelle (utilise `Notification`). Option: `User.notifyPrefs String?` (JSON) pour les interrupteurs:
```prisma
model User {
  // ... existant ...
  notifyPrefs String? // JSON { chapterReview, comment, reviewShared } booléens
}
```

### 8.4 Tests
- `pulse`: 304 si rien de nouveau; compte uniquement les notifications visibles (un chapitre non lu ne compte pas; un blocage les retire).
- Recul exponentiel et arrêt à l'état masqué (fonction pure `nextDelay(failures, visible, online)`).
- Marquer lu par chapitre ne touche pas les autres chapitres ni les autres utilisateurs.
- Nettoyage: seules les lignes lues de plus de 90 jours sont supprimées.
- Aucune notification ne contient de texte d'avis.

### 8.5 Risques
- Latence perçue (jusqu'à 45 s): acceptable; bouton d'actualisation manuel.
- Batterie / données: arrêt en arrière-plan, 304 sans corps.
- Plusieurs onglets ouverts: un seul minuteur par onglet; acceptable à cette échelle.

Taille: M.

## 9. Lot 6: fil d'actualité

### 9.1 Comportement
- Onglet « Fil » de l'écran Social: cartes courtes d'une ou deux lignes, une colonne, du plus récent au plus ancien. Chaque carte: photo ronde 40 px, « X a commencé *Titre* », couverture 40 px, date relative; un tap ouvre la fiche du livre (si l'ami a un avis partagé, lien « Voir son avis »).
- Événements (V1):
  - `started`: l'ami a mis le livre « En cours » depuis l'application.
  - `finished`: l'ami a terminé le livre (avec la note en étoiles si elle existe; pas de texte).
  - `review_shared`: l'ami a publié son avis final (lien vers l'avis; pas d'extrait).
  - `goal_reached`: l'ami a atteint son objectif de lecture de l'année.
- Exclus par défaut: avis de chapitre et réponses (jamais dans le fil: la discussion se découvre dans le livre, après lecture du chapitre), notes de lecture, citations, progression en pourcentage, ajouts « à lire », suppressions, imports Goodreads.
- Aucun spoiler: les événements sont générés à partir de gabarits fixes; le texte d'un avis n'entre jamais dans `payload` ni dans l'affichage. Seuls le livre, l'événement, la note en étoiles et la date apparaissent. (La note d'un livre terminé n'est pas considérée comme un spoil.)
- Les événements `started` et `finished` ne sont visibles que si l'auteur a `activityVisibility = "friends"`. `review_shared` est visible dès que l'avis est partagé (l'auteur a explicitement choisi de partager), même si `activityVisibility` est privé: choix par défaut, expliqué dans l'écran de partage. Si l'avis repasse privé: l'événement disparaît à la lecture (vérification de la visibilité courante de l'avis).
- Les changements venant de la synchro ou de l'import Goodreads ne créent PAS d'événement (éviter une rafale à l'import).
- Pagination: curseur `(createdAt, id)`, 20 par page, bouton « Voir plus » (pas de défilement infini: plus simple au lecteur d'écran et au clavier iOS).
- Sans ami ou sans événement: « Rien de nouveau. Vos amis apparaissent ici quand ils partagent leur activité. »

### 9.2 Données (diff Prisma exact)
```prisma
model User {
  // ... existant ...
  activities Activity[]
}

model Book {
  // ... existant ...
  activities Activity[]
}

model Activity {
  id        String   @id @default(cuid())
  userId    String
  kind      String   // started | finished | review_shared | goal_reached
  bookId    String?
  payload   String?  // JSON minimal: { rating?: number, year?: number }. Jamais de texte d'avis.
  dedupeKey String   @unique // ex. "started:<bookId>", "finished:<bookId>:2026", "review:<bookId>", "goal:2026"
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book      Book?    @relation(fields: [bookId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@index([createdAt])
}
```
Migration: `CREATE TABLE "Activity" (...)`, `CREATE UNIQUE INDEX "Activity_dedupeKey_key"`, deux index.

### 9.3 Serveur
- `src/lib/social/activity.ts`: `recordActivity(userId, kind, bookId?, payload?, client)` (upsert sur `dedupeKey`: rejouer ne duplique pas); `removeActivity(userId, dedupeKey)`; `listFeed(viewerId, { cursor, limit = 20 })`: ids d'amis (`friendIdsOf`), filtre `kind` / `activityVisibility` / visibilité courante de l'avis, jointure sur `Book` pour le titre et la couverture, aucune N+1 (une requête d'événements, une pour les livres, une pour les avis concernés).
- Points d'émission (UNIQUEMENT depuis des actions de l'utilisateur dans l'application): après `setStatus` appelé par `/api/library` (pas par l'ingestion Goodreads): `started` quand le statut passe à « En cours »; `finished` quand il passe à « lu » (avec la note de l'avis si elle existe); `removeActivity` quand le statut quitte « lu » / « En cours » depuis moins de 24 h ou quand le livre est retiré; `review_shared` dans `PATCH /api/reviews/share`; `goal_reached` quand le nombre de livres terminés de l'année atteint `ReadingGoal.target` (calcul via `goalsDb`), une fois par année.
- `GET /api/feed?cursor=` -> `{ items, nextCursor }`.
- Nettoyage: événements de plus de 180 jours supprimés de façon opportuniste à la lecture.
- Rétroactivité: aucune. Passer `activityVisibility` à `friends` ne publie pas l'historique.

### 9.4 Interface
- Cartes de 64 px minimum; photo 40 px; texte sur 2 lignes; couverture 40 px. Bouton « Voir plus » 44 px.
- Accessibilité: liste `<ul>`, chaque carte un lien unique `aria-label="Brice a terminé Titre, il y a 2 jours"`.
- Réglage: interrupteur « Partager mon activité avec mes amis » (lot 1) avec description exacte de ce qui est partagé.

### 9.5 Tests
- Un non-ami ne voit aucun événement; un ami voit `started`/`finished` seulement si `activityVisibility = "friends"`; `review_shared` disparaît si l'avis repasse `private`.
- Aucun `payload` ne contient de texte d'avis (assertion sur les clés autorisées).
- Dédoublonnage: deux passages à « lu » du même livre la même année -> un seul événement; repasser de « lu » à « à lire » supprime l'événement.
- L'ingestion Goodreads (`ingestGoodreads`) ne crée aucune ligne `Activity`.
- Pagination: 45 événements -> 3 pages (20, 20, 5), sans doublon ni trou, ordre stable à égalité d'horodatage (tri secondaire par `id`).
- Réseau de 3 comptes: le fil de A ne contient pas les événements de C (non ami).
- `goal_reached`: émis une seule fois par année au franchissement de la cible.
- Coût: `listFeed` avec 50 amis et 1 000 événements ne fait pas plus de 3 requêtes (vérifié par un compteur de requêtes dans le test, si disponible, sinon revue de code).

### 9.6 Risques
- Fuite d'information par l'activité: limitée par le choix d'opt-in, l'absence de rétroactivité et la liste d'événements fermée.
- Croissance de la table: plafond de rétention 180 jours.
- Passage éventuel à PostgreSQL: l'index `[userId, createdAt]` sert déjà la requête fan-in.

Taille: M.

## 10. Récapitulatif des modèles et index

| Lot | Modèles ajoutés | Colonnes ajoutées | Index principaux |
|---|---|---|---|
| 1 | `Avatar`, `Friendship`, `FriendInvite`, `Block` | `User.handle`, `bio`, `activityVisibility` | `handle` unique; `Friendship [userLowId,userHighId]` unique + `[userHighId,status]`, `[userLowId,status]`; `FriendInvite.tokenHash` unique; `Block [blockerId,blockedId]` unique |
| 4 | aucun | `Review.spoilerAll` | aucun |
| 3 | `ChapterReview`, `Comment`, `Notification` | aucune sur l'existant | `ChapterReview [userId,bookId,chapter]` unique + `[bookId,chapter,visibility]`; `Comment [chapterReviewId,createdAt]`, `[reviewId,createdAt]`, `[parentId]`; `Notification [userId,readAt,createdAt]`, `[userId,bookId,chapter]` |
| 2 | aucun | `Review.sharedAt` | `Review [bookId,visibility]` |
| 5 | aucun | aucune | aucun |
| 7 | aucun | `User.notifyPrefs` (facultatif) | aucun |
| 6 | `Activity` | aucune | `Activity [userId,createdAt]`, `[createdAt]`, `dedupeKey` unique |

Migrations: une par lot (`prisma migrate dev --create-only`), jamais lancées serveur de dev actif (client verrouillé). Les migrations de lots indépendants n'ont pas de dépendance croisée, sauf lot 2 et 3 qui exigent les lots 1 et 4.

## 11. Nettoyage et compatibilité des comptes

- Suppression d'un compte: cascade sur toutes les tables sociales (avatar, amitiés, invitations, blocs, avis de chapitre, réponses, notifications, événements). Les réponses de l'utilisateur sous les avis des autres disparaissent avec lui.
- `mergeBookInto` / fusion de doublons (`src/lib/duplicateBooks.ts`): ajouter `ChapterReview` (même schéma que `ChapterRead`: déplacer vers `keep` si la clé `(userId, keepId, chapter)` est libre; sinon laisser la ligne de `drop` supprimée par cascade), `Notification` (`bookId` mis à jour), `Activity` (`bookId` mis à jour, `dedupeKey` recalculée ou ligne supprimée si conflit). `Review` déjà traitée (clé `(userId, bookId)`): en cas de conflit, la ligne de `keep` l'emporte; ses réponses suivent la ligne conservée; les réponses de la ligne supprimée sont déplacées vers la ligne conservée avant suppression.
- Export de données (`/api/export`): contenu de l'utilisateur uniquement (profil, ses avis de chapitre, ses réponses), jamais les contenus des autres.
- Sauvegardes: les photos étant en base, elles sont couvertes par la sauvegarde existante.

## 12. Vérifications manuelles transversales (iPhone, PWA installée)

- Deux comptes A et B: A invite, B accepte; un troisième compte C sans lien ne voit ni A ni B (404 sur `/u/…`).
- Ajouter C comme ami de B seulement: C ne voit rien de A.
- A publie un avis de chapitre 3; B (chapitre 3 non lu) ne voit aucune trace ni pastille; B marque 3 comme lu: la discussion et la pastille apparaissent; B répond; A reçoit la pastille (chapitre 3 lu côté A).
- Spoiler: sélectionner un passage dans le champ sur iPhone, taper « Spoiler » (la sélection ne se perd pas), aperçu: passage masqué; l'ami voit « Spoiler masqué », tape pour révéler; VoiceOver n'annonce pas le texte caché.
- Clavier virtuel: dans la feuille de réponse, la barre d'outils et le bouton « Envoyer » restent visibles au-dessus du clavier.
- Avis final: partager, vérifier que la file Goodreads n'a rien reçu de plus qu'avant; modifier le texte: la synchro Goodreads se comporte comme avant.
- Retirer un ami: ses contenus disparaissent sans rechargement manuel après `router.refresh()`.
- Mode avion: l'envoi d'une réponse échoue proprement, le brouillon est conservé.
- Pastille: un seul chiffre par carré; « 99+ » au-delà.

## 13. Hors périmètre et décisions ouvertes (avec choix par défaut)

| Décision ouverte | Choix par défaut |
|---|---|
| Amitié réciproque ou abonnements | Réciproque (invitation). Abonnements asymétriques: plus tard si besoin |
| Invitation par lien ou par pseudo | Lien à usage unique, 7 jours |
| Photo: base ou fichiers | En base (`Bytes`), JPEG 256 px, <= 120 Ko |
| Syntaxe du spoiler | `||texte||`, sans HTML ni markdown |
| Révélation des spoilers pour un lecteur qui a terminé | Toujours un tap, avec « Tout révéler » |
| Avis de chapitre: brouillon ou publié d'emblée | Brouillon privé jusqu'à « Publier aux amis » |
| Visibilité de la discussion | Chapitre lu (pas seulement déverrouillé) ou livre terminé |
| Avis final pour un lecteur qui n'a pas fini | Note visible, texte replié, serveur n'envoie pas le texte sans `reveal` |
| Fil d'actualité: activité | Privée par défaut, proposée à l'acceptation d'un ami |
| Contenu du fil | Événements fermés, sans texte, hors chapitres |
| Écritures sociales hors ligne | Non en V1, brouillon local |
| Temps réel | Sondage 45 s avec ETag; pas de SSE |
| Notifications push | Non en V1 |
| Condensé | Assemblage + gabarit + note suggérée; IA facultative en dernier (`claude-haiku-5-5` par défaut, `claude-sonnet-5-5` en option) |
| Modération | Bloquer, retirer, signaler à l'administrateur (`ADMIN_EMAIL`), supprimer/éditer son contenu |
| Signalement sans `ADMIN_EMAIL` | Masque seulement pour le signaleur |
| Réponses imbriquées | Une couche d'affichage avec mention du destinataire |
| Langue des textes | Français d'abord (comme l'application) |
| Tri des avis des amis | Du plus récent au plus ancien |

Hors périmètre: groupes ou clubs publics, messagerie privée séparée, « j'aime » et réactions emoji, mentions `@` avec notifications ciblées, images dans les messages, liens cliquables dans les messages, classement ou statistiques sociales, recherche d'utilisateurs, notifications push, écriture sociale hors ligne, envoi de contenu social vers Goodreads, administration multi-utilisateurs avancée.

## 14. Risques globaux

- **Fuite de spoilers**: toute lecture sociale passe par `access.ts`; le test de non-régression « un utilisateur sans le chapitre lu ne voit rien » est obligatoire avant livraison du lot 3.
- **Fuite de confidentialité**: toute nouvelle route de lecture doit avoir un test « un tiers ne voit jamais un avis privé ». Défaut: fail-closed.
- **Goodreads**: conversion des marqueurs et garde de suppression (1.5) sont les deux points d'intégration à surveiller; ne pas livrer le lot 4 sans les tests de `sameText` et de fusion.
- **SQLite**: écrivain unique; surveiller le verrouillage à la hausse du nombre d'utilisateurs; migration vers PostgreSQL à prévoir au-delà du petit cercle (photos, `RateLimiter`, `Bytes`).
- **iOS PWA**: clavier virtuel, sélection de texte, WebP, arrière-plan suspendu; tests sur appareil réel obligatoires pour la barre spoiler et la feuille de réponse.
- **Client Prisma verrouillé** par le serveur de dev: arrêter le serveur avant `migrate`/`generate`; tant que le client n'est pas régénéré, le code référençant les nouveaux modèles ne compile pas.
- **Service worker**: ne jamais mettre en cache les réponses sociales (1.1).
- **Cohérence des numéros de chapitres entre éditions**: avertissement, jamais d'alignement automatique.
