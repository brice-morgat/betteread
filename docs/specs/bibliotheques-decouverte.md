# Spécification: listes thématiques, tropes sur les fiches, Découvrir en français

Statut: à implémenter. Aucun code de production dans ce document.
Trois parties (« lots ») découpables. Ordre recommandé en section 6. Les mesures de la section 1 ont été faites le 2026-12-06 sur les vraies sources (aucune clé n'est reproduite ici).

## 0. Constat sur l'existant

### 0.1 Listes (« Mes listes »)

- Modèle `Shelf` (`userId`, `name`, `kind` = `to-read | reading | read | custom`, `createdAt`, unique `[userId, name]`) et `ShelfItem` (`shelfId`, `bookId`, `addedAt`, unique `[shelfId, bookId]`). Un livre peut déjà être dans plusieurs listes personnalisées (relation n-n). Les listes personnalisées EXISTENT donc déjà.
- `src/lib/library.ts`: `createList` (upsert par nom, `listName()` réserve « À lire / En cours / Lus » en ajoutant « (liste) »), `addToList`, `removeFromList`, `deleteList`, `customLists`, `getState` (`listIds`). API: `POST /api/library` actions `list-create` (avec `ref` optionnel: crée puis ajoute), `list-add`, `list-remove`, `list-delete` (zod dans `src/app/api/library/route.ts`). La réponse renvoie `library` et `lists`.
- UI: `BookActions` (bouton « + Ajouter à une liste », cases à cocher, mini-formulaire « Nouvelle liste… ») sur la fiche ET dans le panneau de `BookBrowser` (donc depuis tout résultat de Découvrir/recherche, en deux taps). `/lists` (`src/app/(app)/lists/page.tsx`): rangées horizontales « En cours / À lire / Lus » puis une rangée par liste personnalisée avec lien « Supprimer », puis `CreateListForm`.
- Synchro Goodreads: les étagères personnalisées Goodreads sont IMPORTÉES comme listes (`importShelves`, fusion à trois voies `goodreadsMerge`: ajouts/retraits seulement si le côté Goodreads a changé depuis le dernier instantané; une liste locale n'est jamais poussée vers Goodreads, `list-add` ne met rien en file). Le nom de la liste est donc la clé de rapprochement avec Goodreads.
- Manque réel par rapport à Goodreads (et à ce que demande l'utilisateur): description de liste, page détaillée par liste (`/lists/[id]`), retrait d'un livre depuis la liste elle-même, renommage, tri, couverture en mosaïque, suggestions de thèmes de départ, indication « déjà dans la liste (autre édition) », liens de la fiche vers ses listes, aperçu du nombre de livres sans surcharger `/lists` (une rangée par liste devient illisible à 10 listes).
- Hors ligne: la page `/lists` est mise en cache réseau d'abord par `public/sw.js` (`isCacheablePage`: `pathname === "/lists"` ou `/book/*`). Les écritures de listes exigent d'être en ligne (pas de file IndexedDB pour les listes).

### 0.2 Découvrir (`src/app/(app)/page.tsx`)

- Langue = cookie `br_lang` (`getLang()`, défaut `fr`, `LangToggle` « Français / Toutes les langues », `setLang` dans `src/app/actions.ts`). Il n'y a PAS de réglage séparé: ce bouton est le sélecteur de langue à réutiliser.
- Mode `fr`: « Populaires en France (ebooks Apple Books) » (flux Apple top-paid, 25 livres, `charts.ts`), « Nouveautés récentes » (Apple + Google `orderBy=newest`, filtré 120 jours), puis `CURATED_ROWS` (5 rangées de 7 à 10 titres écrits à la main dans `src/data/curated.ts`, résolus via Google Books/Open Library, cache 7 jours). C'est TOUT le contenu français: ~60 titres curés + 25 Apple.
- Mode `all`: « Sorties populaires du mois (Goodreads) » (15 livres, page HTML analysée), « Tendances du moment » (Open Library trending, 20), puis 5 rangées Open Library par sujet (`science_fiction`, `fantasy`, `mystery_and_detective_stories`, `romance`, `history`, 20 chacune). C'est la « liste anglaise assez bien fournie » de la demande: ~135 livres, dont aucun n'est adapté en français.
- Mécanique réutilisable: `cachedList(key, build, {ttl})` (`lastKnown.ts`: cache mémoire + fichier dans `.next/cache/betterread-lists`, « dernière liste connue » servie immédiatement et rafraîchie en arrière-plan, délai de rangée 6 s, `PER_LIST = 2` rapprochements simultanés), `resolveList`, `resolveBook(title, authors, {lang})` (Google `intitle:"…" inauthor:"…"` puis Open Library, exige couverture et titre/auteur concordants via `match.ts`: `titleMatches` gère tomes et sous-titres, `authorMatches` compare les noms de famille), `uniqueBooks`, disjoncteur Google (`Breaker`, 10 min sur 403/429) et file `throttled` (3 appels parallèles).
- Limite à connaître: le cache disque est dans `.next/cache` (perdu à chaque build/redéploiement Docker); il ne convient pas à des résultats coûteux à reconstituer comme les éditions françaises retrouvées (lot 3), d'où une table en base.

### 0.3 Genres déjà présents

- `src/lib/providers/genres.ts`: `cleanGenres`, `genresFromCategories` (catégories Google découpées sur « / »), `mergeGenres`; `MergedBook.genres` (≤ 12) rempli par `build()` dans `aggregate.ts`; affichés par `GenreTags.tsx` (pastilles, « + N autres » après 6) sur la fiche (`src/app/(app)/book/[id]/page.tsx`). Open Library ajoute `subjects` de l'œuvre (`workDetails`). Ce sont des GENRES, pas des tropes (mesure 1.3).

## 1. Mesures sur les sources réelles

### 1.1 Livres français « populaires / nouveautés / par thème »

| Requête (Google Books, `langRestrict=fr`) | Constat mesuré |
|---|---|
| `subject:fantasy`, `subject:romance`, `subject:fiction` + `orderBy=newest` | Résultats presque tous anglais (0 à 2 français sur 15). `langRestrict` est un simple biais, pas un filtre, surtout avec `subject:`. Jeunesse et classiques mélangés. |
| `orderBy=newest` | Dates futures (jusqu'à 2028), très majoritairement autoédité (Amazon KDP, auteurs inconnus). Sur 8 requêtes de genre (20 résultats chacune, 2026-06 à aujourd'hui, ISBN 978-2/979-10, couverture, description ≥ 150 caractères): 8, 2, 8, 6, 0, 1, 0 retenus selon le genre. Aucune notion de popularité. |
| `orderBy=relevance` + mots français (« roman policier », « romance historique ») | 12/12 français pour « roman policier », mais ouvrages techniques/essais sur le genre mélangés (« Le roman policier », « Trésors du roman-policier »), vieux textes numérisés (1857, 1878, 1898), titres sans couverture. 0 retenu en « nouveautés » avec les mêmes filtres. |
| Mots anglais seuls (« fantasy », « romance », « thriller ») | « romance »: 0/12 français et plusieurs essais (« Romance Languages »); « fantasy »: bruit (Fantasy Football and Mathematics). |
| `maxResults=40` | La clé testée a renvoyé 20 résultats maximum par appel (pagination par `startIndex`). À reconfirmer au début du lot 3 (le code actuel demande 40). |
| Champ `volumeInfo.language` | Fiable: sert de filtre fort (`=== "fr"`) en plus de `langRestrict`. ISBN `978-2` / `979-10` = édition francophone. |

Open Library (mesuré, avec un incident: le service n'a pas répondu pendant ~10 minutes puis est revenu, ce qui confirme l'intérêt du disjoncteur): `subject:fantasy language:fre sort=rating` renvoie `Watchmen`, `The Martian`, `Six of Crows`…: les TITRES sont anglais (œuvres ayant une édition française), pas les titres français. C'est une liste d'œuvres, à convertir.

Apple Books FR (mesuré):

- Flux RSS `top-paid/25`: répond mais renvoie par intermittence 502/504 (`top-paid/50` a expiré dans 3 essais sur 3 ce jour-là; le code a déjà le repli 50 puis 25). `top-free/25` répond (surtout des classiques du domaine public). Chaque entrée porte un tableau `genres` avec des noms FRANÇAIS (« Romance contemporaine », « Policier et suspense », « Fiction historique », « BD et mangas »…) que `parseAppleFeed` ignore aujourd'hui. Sur 25 livres: 12 « Romans et littérature », 4 « Policier et suspense », 3 « Romance », 2 « BD et mangas »: trop peu par genre pour faire des rangées de genre avec le seul classement.
- API de recherche iTunes `https://itunes.apple.com/search?term=<mot>&country=fr&media=ebook&limit=40` (publique, sans clé): renvoie jusqu'à 48 livres avec description française, `genres` en français (« Épopées fantasy », « SF et fantasy », « Romance historique »…), `averageUserRating` et `userRatingCount` (44 livres sur 48 avaient un nombre de notes pour « fantasy »). C'est le seul signal de popularité française mesuré. Défauts: mélange d'autoédités anglophones sur les mots anglais (« enemies to lovers »: 14/18 anglais), pas de filtre de langue; avec des mots français (« romance historique ») les résultats sont français. Quota: plafond non mesuré (Apple documente environ 20 requêtes/minute par IP): cache 6 h obligatoire.
- `itunes.apple.com/lookup?isbn=` non concluant (aucun résultat sur l'ISBN testé): ne pas s'en servir.

BnF (SRU catalogue.bnf.fr): injoignable depuis la machine de test (échec de connexion en 7 s). Non mesuré, NON retenu. Babelio/Goodreads/Kobo: non testés (anti-robot).

### 1.2 Adaptation anglais → français (le point central de la demande 4)

Échantillon: 20 titres anglais réels (blockbusters et livres plus discrets). Méthode mesurée, par ordre de fiabilité:

1. Pont Wikipédia: API `https://en.wikipedia.org/w/api.php?action=query&titles=<A|B|C…>&prop=langlinks&lllang=fr&lllimit=500&redirects=1&format=json`. Une seule requête traite 20 titres (jusqu'à 50). On essaie `Titre (novel)` puis `Titre`. Donne le titre français officiel quand l'article existe: « Un palais d'épines et de roses », « Projet Dernière Chance (livre) », « Les Sept Maris d'Evelyn Hugo », « Jamais plus » (It Ends with Us), « La Bibliothèque de minuit », « La Femme de ménage » (The Housemaid), « Piranèse (roman) », « Hunger Games (roman) », « Dune (roman) ». Pas de lien français pour The Song of Achilles, Atomic Habits, Red Rising, Beach Read, Lessons in Chemistry (5/20).
2. Puis Google Books: `intitle:"<titre français>" inauthor:"<nom de famille>"` + `langRestrict=fr`, filtré (`language=fr`, ISBN `978-2`/`979-10`, auteur concordant, titre concordant). Résultat: 15/20 (75 %) par les étapes 1+2.
3. Repli `intitle:"<titre anglais>" inauthor:"<nom>"` fr (titres conservés tels quels en France: Fourth Wing, Red Rising, et « Un rien peut tout changer » via sous-titre): +2, soit 17/20 (85 %).
4. Repli requête libre `"<titre anglais>" <auteur>` fr: +2 corrects au jugé humain (Beach Read -> « Comme dans un roman d'été », Lessons in Chemistry -> « Leçons de chimie »), 19/20 au total, mais NON vérifiable automatiquement (aucune garantie) et à risque de faux positif: réservé à une validation par un indice (voir 3.3, étape D).
5. Non réussi: The Song of Achilles (« Le Chant d'Achille » existe chez Google, on ne peut pas le relier sans pont).

Méthodes écartées (mesurées): requête `inauthor:"<auteur>"` seule (le livre voulu n'est pas dans les 20 premiers: Normal People, ACOTAR tome 1), recherche iTunes (renvoie l'édition anglaise), Wikidata (`wbsearchentities` n'a rien renvoyé avec nos requêtes), Open Library pour le pont de traduction (la recherche `lang=fr` renvoie l'édition anglaise en premier, sans titre français pour Project Hail Mary ni The Song of Achilles; peut servir à confirmer une édition `fre` quand elle existe, à hauteur de 8 œuvres sur 276 pour le trope « enemies to lovers »).

Défauts de sélection observés à traiter dans le scoring: Google renvoie le tome 5 avant le tome 1 (ACOTAR T5, Dune tome 5), des intégrales, des carnets (« le carnet officiel »), des variantes « e-book », « Version française » (acceptable), des couvertures absentes sur certaines éditions. D'où l'exigence « tome 1 / titre exact d'abord » et la préférence couverture + description.

Quota: une rangée de 20 livres à froid = 1 requête Wikipédia + 20 à 40 requêtes Google. Avec cache en base (3.2), le régime établi est proche de 0.

### 1.3 Tropes (« enemies to lovers », « slow burn »…)

- Google `categories`: aucun trope (uniquement « Fiction », « Juvenile Fiction »…). Open Library `subjects` d'une fiche: aucun trope sur 3 best-sellers testés (Fourth Wing, ACOTAR, Song of Achilles).
- Open Library, recherche par sujet (en anglais): `subject:"enemies to lovers"` = 276 œuvres (Corrupt, Icebreaker, Twisted Hate, Twisted Games, Heated Rivalry…), `subject:"slow burn"` = 54, `subject:"found family"` = 39. Donc il existe des tropes dans Open Library, mais pas sur toutes les fiches, et en anglais seulement. Avec `language:fre`: 8 œuvres seulement pour « enemies to lovers » (Culpa mía, Alchemised, Wallbanger, Beautiful Bastard, Lightlark…).
- Google, recherche plein texte française, filtrée (`language=fr`, ISBN FR, couverture, description ≥ 200), puis CONFIRMÉE par un motif dans titre + description (2 pages de 20 par requête, 2 à 3 requêtes par trope):

| Trope | Candidats FR retenus | Confirmés dans le texte | Exemples |
|---|---|---|---|
| enemies to lovers | 22 | 6 | Broken Kiss, Te détester pour Noël, L'Institut Everness |
| slow burn | 11 | 5 | Dunbridge Academy (Sarah Sprinz), Hearts of Thunder |
| found family | 8 | 0 | aucun (les descriptions françaises n'emploient pas l'expression) |
| dark romance | 17 | 13 | Dark Romance (Penelope Douglas), Accords malsains, Impurs |
| fake dating | 19 | 7 | Amoureuse de mon faux petit ami (R.S. Grey), Funny Story (Emily Henry) |

  La PRÉCISION des confirmés est bonne (chaque motif apparaît réellement), le RAPPEL est faible et la source est dominée par l'autoédition.
- Détection sur la description des livres connus (20 romances/fantasy anglaises à gros tirage: Fourth Wing, ACOTAR, Beach Read, The Love Hypothesis, Icebreaker…): 1/20 seulement a un trope dans sa description (Funny Story: fake dating, grumpy sunshine). Les éditeurs traditionnels n'écrivent pas les tropes dans la quatrième de couverture.

Conclusion de stratégie (validée par ces mesures): la détection automatique seule ne suffit pas. Sources combinées, par ordre de valeur: (1) catalogue de tropes codé en dur avec LISTES DE GRAINES (titres connus, rapprochés par `resolveBook` puis convertis en français, lot 3); (2) sujets Open Library (anglais, convertis); (3) requêtes Google françaises avec confirmation par motif; (4) détection par motifs sur description/sujets pour étiqueter les fiches; (5) étiquettes personnelles posées par l'utilisateur (comme les étagères Goodreads), qui sont la seule source exhaustive pour SES livres.

### 1.4 Chiffres pour le dimensionnement

- Google: 1 appel par résolution de titre (jusqu'à 2). Quota par défaut annoncé par Google: 1 000 requêtes/jour pour une clé sans quota relevé (valeur à vérifier dans la console, non mesurée). Garde-fou proposé: 600 appels/jour comptés en mémoire + persistés; au-delà, on sert le cache et on affiche ce qui est prêt.
- Wikipédia: 1 appel par lot de 20 titres, sans clé; `User-Agent` explicite recommandé (« BetterRead/1.0 (usage privé) », sans coordonnées).

## 2. Décisions par défaut (modifiables par l'utilisateur sans bloquer)

| Question | Choix par défaut |
|---|---|
| Où choisir la langue? | Le bouton existant (`br_lang`: Français / Toutes les langues). Pas de nouveau réglage. En `fr`, tout Découvrir est français; en `all`, inchangé (anglais). |
| Un livre sans édition française trouvée, en mode `fr`? | Écarté de la rangée (l'utilisateur veut du français). Exception: s'il y a moins de 8 livres convertis, on garde la rangée seulement si elle en compte ≥ 5; sinon elle disparaît. Les ouvrages originellement français sont gardés tels quels. |
| Un livre anglais lu par l'utilisateur dans sa langue d'origine? | Le bouton « Voir l'édition originale » sur la fiche française (affiché quand le lien de traduction est connu) ouvre l'édition anglaise. |
| Renommer une liste importée de Goodreads? | Interdit (le nom est la clé de synchro). Listes locales: renommage autorisé. |
| Écriture des listes hors ligne? | Non (en ligne seulement, message clair). La lecture de `/lists/[id]` est mise en cache comme `/lists`. |
| Tropes saisis par l'utilisateur? | Oui, lot 2b (étiquettes personnelles, catalogue fermé + saisie libre limitée). |
| Ordre manuel des livres d'une liste? | Non au lot 1 (tri par ajout, titre, auteur). Ordre manuel = option lot 1c. |
| Cache des éditions françaises | Table en base (`EditionLink`), pas le fichier `.next/cache`. |
| Listes partagées entre proches? | Hors périmètre (social plus tard). |

## 3. LOT 3: Découvrir en français (conversion de la liste anglaise)

Valeur la plus forte: c'est la partie jugée « absolument nulle ». Aucune dépendance vers les lots 1 et 2. Il fournit la brique de conversion que le lot 2 réutilise.

### 3.1 Contenu cible du mode `fr`

Ordre des rangées (chacune est dans un `<Suspense>` comme aujourd'hui, `min` d'éléments pour s'afficher):

1. Populaires en France (Apple Books) (existant).
2. Nouveautés récentes (existant, filtre renforcé: voir 3.5).
3. « Sorties populaires du mois (Goodreads), en français »: les 15 de `popularThisMonth` convertis.
4. « Tendances du moment, en français »: `trending(20)` converti.
5. Rangées de genres converties: Science-fiction, Fantasy, Policier & thriller, Romance, Histoire (mêmes sujets Open Library que le mode `all`), 20 livres chacune avant conversion.
6. Rangées par genre issues d'Apple FR (nouveau, 3.4): « Fantasy », « Romance historique », « Thriller », « Polar », « Jeunesse » classées par `userRatingCount`.
7. `CURATED_ROWS` actuels (déjà français) conservés.
8. Rangée de puces « Par thème / trope » (lot 2, quand il existe).

### 3.2 Données: table `EditionLink`

```prisma
// Édition française retrouvée pour une œuvre connue par titre + auteur (anglais ou autre).
model EditionLink {
  id         String   @id @default(cuid())
  key        String   @unique   // norm(titre sans tome/sous-titre) + "|" + nom de famille normalisé du 1er auteur
  title      String             // titre source (tel qu'affiché dans la rangée)
  author     String
  status     String             // found | none
  method     String?            // wikipedia | intitle-en | free-query
  frTitle    String?
  frAuthors  String?            // JSON string[]
  frIsbn13   String?
  frGoogleId String?
  frCoverUrl String?
  checkedAt  DateTime @default(now())

  @@index([status, checkedAt])
}
```

Migration `prisma/migrations/<horodatage>_edition_link/migration.sql` (créée plus tard par `prisma migrate dev --create-only`, jamais pendant la rédaction; ne pas lancer `generate` tant que le serveur de dev tourne):

```sql
CREATE TABLE "EditionLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "method" TEXT,
    "frTitle" TEXT,
    "frAuthors" TEXT,
    "frIsbn13" TEXT,
    "frGoogleId" TEXT,
    "frCoverUrl" TEXT,
    "checkedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "EditionLink_key_key" ON "EditionLink"("key");
CREATE INDEX "EditionLink_status_checkedAt_idx" ON "EditionLink"("status", "checkedAt");
```

Durées de validité: `found` 180 jours; `none` 30 jours (un échec ne se réessaie pas à chaque visite). Une erreur réseau/quota n'écrit RIEN (on ne mémorise pas une panne comme un « introuvable »). Table sans lien avec `User` (donnée de catalogue, partagée par tous les proches).

### 3.3 Serveur: `src/lib/providers/translate.ts`

Fonction principale (signature):

```ts
export interface FrenchEdition { id: string; title: string; authors: string[]; isbn13: string; coverUrl?: string; method: "wikipedia" | "intitle-en" | "free-query" | "already-french" }
export async function findFrenchEdition(title: string, authors: string[]): Promise<FrenchEdition | null>;
export async function findFrenchEditions(items: { title: string; authors: string[] }[]): Promise<(FrenchEdition | null)[]>; // une requête Wikipédia pour le lot
```

Algorithme de `findFrenchEditions` (ne lève jamais pour un échec isolé; lève `ProviderUnavailableError` seulement si TOUT a échoué):

0. `key = editionKey(title, authors)`; lecture de `EditionLink` (valide selon 3.2) -> résultat immédiat.
1. « Déjà français? » si l'ISBN connu commence par `978-2`/`979-10`, ou si le titre contient des mots français très fréquents sans correspondance anglaise (heuristique `looksFrench`), ou si le livre vient d'une source française: renvoyer tel quel (`already-french`), sans appel.
2. Étape A (pont): requête Wikipédia groupée pour tous les titres restants, `titles = T | T (novel) | T (book)`; retire `(roman)`, `(livre)`, `(série littéraire)` du titre français obtenu. Délai 6 s; en erreur -> passer à l'étape B sans titre français.
3. Étape B (Google, titre français): `intitle:"<fr>" inauthor:"<nom>"`, `langRestrict=fr`, `maxResults=20`, `revalidate: 7 jours`. Filtres obligatoires: `language === "fr"`, ISBN `978-2|979-10`, `authorMatches`, `!isNoise`, titre concordant (`titleMatches` dans les deux sens, ou le titre français est contenu dans le candidat sans « intégrale », « coffret », « carnet », « résumé », « e-book »).
4. Étape C (titres inchangés): même requête avec le titre anglais.
5. Étape D (requête libre `"<titre anglais>" <auteur>`, fr): n'est acceptée que si le candidat est français, de même auteur, et que sa description contient le titre anglais OU le sujet du livre ne laisse aucun doute (même premier mot significatif du titre en commun); sinon rejet. Activable par constante `ALLOW_FREE_QUERY` (défaut `true`; passer à `false` si les faux positifs se voient en validation manuelle).
6. Choix parmi les candidats retenus, score décroissant: tome 1 ou sans tome (`parseTitle().volume ?? 1 === 1`) +50; titre exact (normalisé) +30; a couverture +15; description ≥ 100 caractères +10; pas de mention « Version française »/« Nouvelle édition » −0 (acceptées); édition la plus récente à égalité.
7. Écriture `EditionLink` (`found` ou `none`); renvoi.

Le résultat est converti en `ChartItem` (`id = isbn_<isbn13>`, titre/auteurs/couverture français), donc ouvrir la tuile ouvre la fiche de l'ÉDITION FRANÇAISE (le mécanisme `getBookById` complète avec Open Library via l'ISBN).

Intégration dans `charts.ts`:

```ts
export function frenchRow(key: string, source: () => Promise<ChartItem[]>): Promise<ChartItem[]>
// cachedList(`fr-${key}`, publish => convertit source() avec findFrenchEditions, uniqueBooks, ttl 24 h)
```

- `popularThisMonthFr`, `trendingFr`, `bySubjectFr(subject)`: utilisent `frenchRow("goodreads-month", popularThisMonth)`, etc. La rangée source anglaise est elle-même en cache (`goodreads-month` 6 h, Open Library 30 min à 6 h): aucun appel doublé.
- Les éléments sont publiés au fur et à mesure (`publish`) pour que la rangée apparaisse avec ce qui est déjà converti (même mécanique que `resolveList`); `PER_LIST = 2` et la file `throttled` limitent la charge.
- Quota: `src/lib/providers/quota.ts` (compteur Google par jour UTC, `GOOGLE_DAILY_BUDGET` défaut 600; `consume(n)` renvoie faux au-delà). `resolveBook` et `findFrenchEditions` consultent le compteur; au dépassement, la conversion s'arrête, la rangée affiche ce qui est connu (cache DB) et réessaie le lendemain. Le disjoncteur actuel (403/429: 10 min) est conservé.
- Échec (réseau, quota): la rangée converties-en-partie reste (dernière liste connue); si aucune donnée, elle disparaît (comportement actuel des `Row`). Jamais d'erreur visible; un commentaire discret « Quelques titres sont encore en cours de recherche. » seulement si `degraded` ET moins de 8 livres.

### 3.4 Rangées de genre via Apple FR (indépendante de la conversion)

`src/lib/providers/apple.ts`: `searchAppleFr(term, limit = 40)`; parse `results[]` -> `{ title: trackName, authors: [artistName], coverUrl: artworkUrl100 remplacé par 300x450bb, description, genres: genres.filter(≠ "Livres"), rating, ratingCount, releaseDate }`. Filtres: description détectée française (`looksFrench`), `ratingCount ≥ 10` (sinon repli sans seuil si < 8 résultats), pas de `isNoise`, `uniqueBooks`. Tri par `ratingCount` décroissant. Chaque livre est rapproché par `resolveBook` (comme `resolveEntries`) pour obtenir un `isbn_/gb_/ol_` ouvrable; cache `apple-genre-<terme>` 12 h.

- Termes par défaut (français seulement: les termes anglais ramènent de l'autoédité anglophone): `fantasy`, `romance historique`, `thriller psychologique`, `polar`, `science-fiction`, `roman jeunesse`, `romance contemporaine`, `fantasy médiévale`.
- Bonus: `parseAppleFeed` conserve désormais `genres[]` (champ optionnel de `ChartEntry`) pour étiqueter les fiches (genres français) sans appel supplémentaire.
- Plafond Apple non mesuré: `throttled` + 1 requête par terme et par 12 h = au plus 8 requêtes par jour.

### 3.5 Nouveautés: durcir le filtre Google

`googleRecent` garde les critères actuels (date complète, ISBN, couverture, auteur) et ajoute: `volumeInfo.language === "fr"`, ISBN `978-2|979-10`, date ≤ aujourd'hui, description ≥ 150 caractères; et une requête en MOTS FRANÇAIS plutôt que `subject:fiction` (Google ignore `subject:` pour la langue): par exemple `roman` + `orderBy=newest` + `langRestrict=fr`, 2 pages. Tri final: Apple d'abord (déjà le cas), puis Google. Résultat attendu mesurable à la validation: au moins 8 nouveautés avec couverture sur une semaine ordinaire; sinon la rangée disparaît (min 3).

### 3.6 UI

- `src/app/(app)/page.tsx` (branche `lang === "fr"`): ajout des `<Row>` de 3.1 dans l'ordre; `OL_ROWS` partagé entre les deux langues (titres des rangées traduits: « Science-fiction », « Fantasy », « Policier & thriller », « Romance », « Histoire »).
- Chaque tuile issue d'une conversion peut porter, dans le panneau de `BookBrowser`, un lien « Voir l'édition originale » (champ optionnel `originalId` dans `CoverItem`/`ChartItem`, renseigné quand `method !== "already-french"`). Pas de badge sur la tuile.
- Aucun nouveau contrôle de langue. `LangToggle` inchangé.
- a11y: les titres de rangée restent des `h2`; la rangée en cours de chargement garde `aria-busy="true"` (squelette actuel); pas d'information portée uniquement par la couleur.

### 3.7 Tests Vitest (aucun appel réseau: `vi.stubGlobal("fetch", …)` par hôte, comme `charts.test.ts`)

Fixtures à capturer au début du lot par `curl`, puis RÉDUITES à 3 à 6 entrées dans `src/lib/providers/__fixtures__/`:

- `wikipedia-langlinks.json`: réponse réelle `action=query&prop=langlinks` pour `A Court of Thorns and Roses`, `The Name of the Wind`, `Atomic Habits` (sans lien fr) avec `normalized`/`redirects`.
- `google-fr-acotar.json`: réponse `intitle:"Un palais d'épines et de roses" inauthor:"maas"` (tomes 1, 2 et 5, une édition sans couverture).
- `google-fr-fourth-wing.json`: titre conservé (« Fourth Wing - Version française », « Fourth wing Tome 1 »).
- `apple-search-fantasy.json`: 5 résultats de la recherche iTunes (dont 1 sans `userRatingCount`, 1 description anglaise).
- `apple-top.json` (existant): ajout des `genres`.

Tests, fichier `src/lib/providers/translate.test.ts`:

1. `editionKey`: « Dune (Tome 1) » et « Dune » -> même clé; accents/casse ignorés; auteur sans point (« J. R. R. Tolkien » -> `tolkien`).
2. `parseLanglinks`: titres normalisés + redirections; retire « (roman) » et « (livre) »; renvoie `undefined` sans lien fr.
3. `pickEdition`: avec 3 candidats (tome 5, tome 1, intégrale) choisit le tome 1; écarte « carnet », « résumé », livre non français, ISBN `978-0`, auteur différent.
4. `findFrenchEditions` (fetch simulé): trouve ACOTAR via Wikipédia + Google (étape B, 1 requête Wikipédia pour tout le lot); passe à l'étape C pour Fourth Wing; renvoie `null` pour The Song of Achilles (aucun pont, étape D refusée faute d'indice); écrit/relit `EditionLink` (base simulée avec un `Map`); ne relance PAS d'appel au second passage; n'écrit rien quand Google répond 429 (et trip du disjoncteur).
5. Quota: au-delà de `GOOGLE_DAILY_BUDGET`, aucun appel Google n'est émis et les éléments en cache sont renvoyés.
6. `frenchRow`: ordre conservé, doublons de même œuvre retirés (`uniqueBooks`), éléments sans édition écartés, `publish` appelé progressivement.
7. `searchAppleFr`: tri par `ratingCount`, description anglaise rejetée, `ratingCount` manquant géré, `genres` sans « Livres ».
8. `parseAppleFeed`: conserve `genres` sans casser les tests actuels de `charts.test.ts`.
9. Non-régression: avec `lang !== "fr"`, `page.tsx` n'appelle aucune fonction de conversion (test d'une fonction pure `rowsFor(lang)` extraite si nécessaire).

### 3.8 Risques

- Dépendance à Wikipédia: étape A seulement; sans elle, on tombe à 2 méthodes de repli (mesure: 15/20 avec le pont; sans lui, seulement 2/20 par les étapes C et 2 de plus par la requête libre, soit environ 4/20). Mitigation: cache 180 jours et rangée « dernière liste connue ».
- Faux positif d'édition (mauvais tome, intégrale): scoring + filtre bruit + validation manuelle de 20 livres.
- Quota Google: budget journalier + cache; la première visite d'une instance neuve est la plus coûteuse (≈ 7 rangées × 20 = 140 titres, soit 150 à 300 appels), à lancer progressivement (`PER_LIST`).
- Lenteur de la première visite (délai 6 s par rangée): inchangé, « dernière liste connue » masque la suite.
- Open Library intermittent: aucun nouveau point critique (déjà protégé par `Breaker`).

### 3.9 Taille et découpage

- 3a (M): `EditionLink`, `translate.ts`, `frenchRow`, rangées converties (Goodreads, tendances, 5 genres), quota. ~350 lignes + 250 de tests.
- 3b (S/M): `apple.ts` + rangées de genre Apple + `genres` du flux, filtre de nouveautés.
- 3c (S): lien « Voir l'édition originale » (`originalId`).

### 3.10 Validation manuelle

1. Base vide de `EditionLink`, mode Français, accueil: les rangées converties apparaissent progressivement; ouvrir 10 tuiles: chaque fiche est en français (titre, couverture, résumé français ou absent).
2. Rechargement: aucune nouvelle requête Google (observer les journaux; `EditionLink` rempli).
3. Couper le réseau/mettre une clé invalide: la page s'affiche, les rangées connues restent, aucune erreur visible.
4. Bascule « Toutes les langues »: l'accueil est identique à aujourd'hui.
5. Sur 20 livres de la rangée Goodreads: au moins 14 corrects (cible 70 %, mesure 75 à 85 %); noter les faux positifs.
6. Nouveautés: couvertures présentes, aucun titre de 2027.

## 4. LOT 1: Listes thématiques (façon Goodreads)

Indépendant. Valeur forte, risque faible (les listes existent).

### 4.1 Modèle de données

```prisma
model Shelf {
  // ... existant ...
  description String?                         // jusqu'à 500 caractères
  sort        String   @default("added")      // added | title | author
  source      String   @default("local")      // local | goodreads (renommage interdit)
  updatedAt   DateTime @default(now()) @updatedAt
}
```

Migration (SQLite: colonnes ajoutées sans recréer la table; `updatedAt` avec `DEFAULT CURRENT_TIMESTAMP` à vérifier à la génération, accepter une variante `RedefineTables` équivalente et qui recopie toutes les colonnes):

```sql
ALTER TABLE "Shelf" ADD COLUMN "description" TEXT;
ALTER TABLE "Shelf" ADD COLUMN "sort" TEXT NOT NULL DEFAULT 'added';
ALTER TABLE "Shelf" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'local';
ALTER TABLE "Shelf" ADD COLUMN "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
```

- `source = "goodreads"` posé par `importShelves` quand la liste est créée par la synchro (et rattrapage: une liste existante dont le nom apparaît dans `customShelves` d'un instantané reçoit `goodreads` à la prochaine synchro).
- Pas de nouveau modèle pour l'ordre manuel en 1a/1b; option 1c: `ShelfItem.position Int @default(0)` + `sort = "manual"`.
- Fusion de doublons (`mergeBookInto` dans `duplicateBooks.ts`): inchangée, `ShelfItem` est déjà traité (unique `[shelfId, bookId]`).

### 4.2 Fonctions (src/lib/library.ts, tests sans base)

- `updateList(userId, shelfId, patch: { name?; description?; sort? })`: vérifie `ownCustomShelf`; `name` trim 1..60, passe par `listName()`, refuse (`Error("Cette liste vient de Goodreads: son nom ne peut pas changer.")`) si `source === "goodreads"`, gère le conflit d'unicité (`Error("Une liste porte déjà ce nom.")`); `description` trim ≤ 500, vide -> null; `sort` ∈ enum.
- `sortItems(items, sort)` pure: `added` = `addedAt` décroissant; `title` = ordre alphabétique normalisé (accents ignorés, articles « Le/La/Les/L'/The/A » ignorés: « L'Étranger » se classe à « E »); `author` = nom de famille normalisé puis titre; stable.
- `listOverview(userId)`: pour `/lists` (nom, description, nombre, 4 premières couvertures, `source`).
- `getList(userId, shelfId)`: détail + livres triés + pour chaque livre son statut (une requête groupée sur les `ShelfItem` de statut du même utilisateur).
- `existingEdition(userId, shelfId, merged)`: utilise `sameWork` (duplicateBooks.ts) pour détecter la même œuvre sous une autre édition dans la liste.
- Zod (`/api/library`): `{ action: "list-update", shelfId, name?, description?, sort? }`; `list-create` accepte `description?` en plus; `list-add` renvoie un champ `duplicateOf?: { bookId, title }` quand `existingEdition` trouve une autre édition (l'ajout est QUAND MÊME fait si l'utilisateur confirme: premier appel `list-add` répond 409 `{ duplicateOf }`, second appel avec `force: true`).

### 4.3 Pages et composants

- `/lists` (existant): les rangées de listes personnalisées sont remplacées par une section « Mes listes thématiques » en grille de cartes `ListCard` (lien vers `/lists/[id]`): mosaïque 2x2 de couvertures (`ListMosaic`, couvertures absentes = tuile neutre), nom, nombre de livres, description sur 2 lignes. « En cours / À lire / Lus » inchangés. Bouton « Nouvelle liste » ouvre `CreateListDialog` (nom, description facultative, puces de thèmes de départ 4.4).
- `/lists/[id]` (nouveau, `src/app/(app)/lists/[id]/page.tsx`, serveur): `h1` nom, description (`ExpandableText` au-delà de 3 lignes), nombre de livres, sélecteur de tri (`<select>` étiqueté, enregistre `sort`), bouton « Modifier » (`EditListDialog`: nom, description; nom désactivé avec explication si `source = "goodreads"`), « Supprimer la liste » (confirm existant). Grille de couvertures (même `BookCover` + titre + auteur + pastille de statut « À lire / En cours / Lu » en texte, pas seulement la couleur) avec, sous chaque livre, bouton « Retirer de la liste » (`list-remove`, `aria-label="Retirer <titre> de la liste <nom>"`, cible 44 px, sans confirm car réversible: message « Retiré. Annuler » `role="status"` 6 s qui rappelle `list-add`).
- État vide de la liste: « Cette liste est vide. Ajoutez des livres depuis une fiche ou depuis Découvrir. » + lien vers `/`.
- `ListPicker` (nouveau composant extrait de `BookActions`: cases à cocher, nom + nombre de livres, tri alphabétique, champ de filtre au-delà de 8 listes, création rapide qui coche la liste créée, annonce `aria-live="polite"` « Ajouté à <liste> / Retiré de <liste> »). `BookActions` l'utilise; la fiche affiche en plus les listes du livre comme liens (« Dans: Médiéval, Romance historique »).
- Ajout depuis les résultats: déjà possible via le panneau de `BookBrowser`. Amélioration 1b: petit bouton « + » 44 px en coin de couverture dans les grilles de résultats (`BookBrowser`) qui ouvre `ListPicker` en popover sans ouvrir le panneau (le `ref` est l'identifiant `isbn_/gb_/ol_` déjà disponible; l'API crée le livre via `ensureBook`, 503 si le fournisseur est en panne: message « Catalogue momentanément indisponible, réessayez. »).
- Service worker: `isCacheablePage` accepte aussi `pathname.startsWith("/lists/")`.

### 4.4 Thèmes de départ (`src/data/listTemplates.ts`)

Puces proposées à la création (nom + description préremplis, modifiables, rien n'est créé tant qu'on ne valide pas; un thème déjà existant est masqué):

Médiéval (« Chevaliers, châteaux et intrigues de cour »), Romance historique, Fantasy épique, Enemies to lovers, Slow burn, Polars nordiques, Classiques à relire, Science-fiction à découvrir, Feel-good / cosy, Lectures de l'été, Jeunesse et famille, Envies du moment. Tableau constant testé (noms uniques, ≤ 60 caractères, non réservés).

### 4.5 Suggestion de livres pour une liste (1c, optionnelle)

Sur `/lists/[id]`, bouton « Chercher des livres pour ce thème » -> `/?q=<nom de la liste>` (aucune nouveauté serveur). Si le nom correspond à un trope du lot 2 (`matchTrope`), le lien pointe vers la rangée du trope.

### 4.6 Tests Vitest

- `sortItems`: par titre (articles et accents ignorés: avec « Dune », « L'Étranger », « Germinal », l'ordre attendu est Dune, L'Étranger, Germinal), par auteur (nom de famille), stabilité, `added` décroissant.
- `updateList` (db simulée comme `library.test.ts`): propriétaire seulement, refus de renommer une liste `goodreads`, nom réservé -> suffixe « (liste) », description trop longue, nom en doublon.
- Zod de `/api/library`: `list-update`, `list-create` avec description; rejet d'un `sort` inconnu.
- `existingEdition`: « Dune » (isbn_…) et « Dune » (autre ISBN) = même œuvre; « Dune » vs « Dune Messiah » différent; tomes différents différents.
- `listTemplates`: invariants.
- `importShelves`: pose `source = "goodreads"` (test dans `goodreadsMerge`/`importGoodreads` existants).
- Composants: pas de tests DOM aujourd'hui dans le dépôt (seulement `ChapterSquare.test.ts`): extraire la logique (`toggleLabel`, `mosaicCovers(items, 4)`, `undoWindow`) en fonctions pures testées.

### 4.7 Risques

- Synchro Goodreads: renommer/supprimer une liste importée ferait réapparaître l'ancienne à la prochaine synchro (d'où le renommage interdit; la suppression reste permise comme aujourd'hui, la liste revient seulement si Goodreads change).
- Ajouter un livre à une liste importée crée un signalement de conflit existant (`conflicts.lists`): comportement actuel inchangé, à mentionner dans la description du bouton (« Cette liste est synchronisée depuis Goodreads: l'ajout reste local »).
- Mosaïque: `healCovers` sur `/lists` s'applique déjà à tous les livres de listes; avec une grille, limiter à 4 couvertures par carte pour ne pas multiplier les rapprochements.

### 4.8 Taille et découpage

- 1a (M): colonnes `Shelf`, `updateList`, `sortItems`, `/lists/[id]`, `ListCard`/`ListMosaic`, retrait, édition. ~300 lignes + tests.
- 1b (S/M): `ListPicker`, bouton « + » sur les couvertures, avertissement d'édition en doublon, SW.
- 1c (S): thèmes de départ, lien « chercher des livres », ordre manuel optionnel.

### 4.9 Validation manuelle

1. Créer « Médiéval » avec une description depuis la puce de thème; y ajouter 5 livres depuis Découvrir (panneau et bouton « + »), puis depuis une fiche.
2. `/lists`: la carte affiche la mosaïque de 4 couvertures et « 5 livres ». Ouvrir la liste: trier par titre puis auteur; retirer un livre puis annuler.
3. Ajouter « Dune » en français puis en anglais: l'avertissement d'autre édition apparaît.
4. Tenter de renommer une liste venue de Goodreads: bloqué avec explication. Renommer une liste locale: OK.
5. Mode avion: la page `/lists/[id]` visitée plus tôt s'affiche; une action d'écriture affiche le message « Hors connexion ».
6. Navigation clavier et lecteur d'écran: chaque bouton de retrait annonce le titre et la liste.

## 5. LOT 2: Tropes et thèmes (fiches + recherche + rangées)

Dépend de 3a pour les rangées françaises (sinon seulement les confirmations Google en français et les graines déjà françaises). La partie « fiche » (2a) est indépendante.

### 5.1 Catalogue (`src/data/tropes.ts`)

```ts
export interface Trope {
  slug: string;            // stable, utilisé dans les URL et en base
  fr: string;              // libellé affiché en français
  en: string;              // libellé anglais (recherche, alias)
  group: "romance" | "personnages" | "intrigue" | "imaginaire";
  patterns: RegExp[];      // appliqués sur texte normalisé (sans accents, minuscules)
  olSubject?: string;      // sujet Open Library (anglais)
  queriesFr: string[];     // requêtes Google plein texte en français (2 maximum)
  seeds?: [title: string, author: string][]; // graines: livres connus (à vérifier avec resolveBook)
  aliases?: string[];      // formes de saisie acceptées
}
```

Catalogue de départ (40 entrées; motifs = formes françaises et anglaises, accents ignorés):

| # | slug | Libellé FR | Libellé EN | Groupe | Motifs de détection (extraits) | Sujet Open Library |
|---|---|---|---|---|---|---|
| 1 | enemies-to-lovers | Ennemis devenus amants | Enemies to lovers | romance | `enemies?[ -]to[ -]lovers`, `ennemis? (devenus?|a|to) (amants?|lovers)`, `de la haine a l'amour` | enemies to lovers |
| 2 | friends-to-lovers | Amis devenus amants | Friends to lovers | romance | `friends?[ -]to[ -]lovers`, `amis? (devenus?|a) amants?`, `de l'amitie a l'amour` | friends to lovers |
| 3 | slow-burn | Romance lente (slow burn) | Slow burn | romance | `slow[ -]?burn`, `romance lente`, `lente montee` | slow burn |
| 4 | fake-dating | Faux couple | Fake dating | romance | `fake (dating|relationship|boyfriend|girlfriend)`, `faux (couple|petit ami|petite amie)`, `fausse relation` | fake dating |
| 5 | marriage-of-convenience | Mariage de convenance | Marriage of convenience | romance | `marriage of convenience`, `mariage (de convenance|arrange|blanc)` | marriage of convenience |
| 6 | forced-proximity | Proximité forcée | Forced proximity | romance | `forced proximity`, `proximite forcee`, `coince(s)? ensemble`, `snowed in` | forced proximity |
| 7 | only-one-bed | Un seul lit | Only one bed | romance | `only one bed`, `un seul lit` | only one bed |
| 8 | grumpy-sunshine | Grincheux et rayon de soleil | Grumpy x sunshine | romance | `grumpy.{0,10}sunshine`, `grincheux.{0,15}(rayon|soleil)` | grumpy sunshine |
| 9 | second-chance | Seconde chance | Second chance | romance | `second chance`, `seconde chance` | second chance romance |
| 10 | forbidden-love | Amour interdit | Forbidden love | romance | `forbidden (love|romance)`, `amour interdit` | forbidden love |
| 11 | love-triangle | Triangle amoureux | Love triangle | romance | `love triangle`, `triangle amoureux` | love triangle |
| 12 | age-gap | Écart d'âge | Age gap | romance | `age gap`, `ecart d'age` | age gap |
| 13 | brothers-best-friend | Meilleur ami du frère | Brother's best friend | romance | `brother'?s best friend`, `meilleur(e)? ami(e)? de (son|mon) frere` | brother's best friend |
| 14 | workplace-romance | Romance au bureau | Workplace romance | romance | `workplace romance`, `romance au bureau`, `patron.{0,15}(employee|assistante)`, `boss.{0,15}secretary` | office romance |
| 15 | small-town | Petite ville | Small town | romance | `small[ -]town`, `petite ville`, `village` (faible) | small town romance |
| 16 | opposites-attract | Les contraires s'attirent | Opposites attract | romance | `opposites attract`, `les contraires s'attirent` | opposites attract |
| 17 | pining | Amour secret / désir contenu | Pining | romance | `pining`, `amoureux en secret`, `amour secret`, `unrequited` | unrequited love |
| 18 | possessive-protective | Protecteur et possessif | Possessive and protective | romance | `possessive`, `protecteur`, `alpha male` | alpha male |
| 19 | dark-romance | Dark romance | Dark romance | romance | `dark romance` | dark romance |
| 20 | mafia-romance | Romance mafieuse | Mafia romance | romance | `mafia`, `mafieu`, `bratva` | mafia romance |
| 21 | sports-romance | Romance sportive | Sports romance | romance | `sports? romance`, `romance sportive`, `hockey` | sports romance |
| 22 | royal-romance | Romance royale | Royal romance | romance | `royal romance`, `prince(sse)? heritier`, `romance royale` | royal romance |
| 23 | holiday-romance | Romance de Noël | Holiday romance | romance | `romance de noel`, `christmas romance`, `holiday romance` | christmas romance |
| 24 | morally-grey | Personnage moralement ambigu | Morally grey | personnages | `morally (grey|gray|ambiguous)`, `moralement ambigu` | morally gray |
| 25 | anti-hero | Anti-héros | Anti-hero | personnages | `anti-?hero`, `anti-?heros` | antihero |
| 26 | found-family | Famille choisie | Found family | personnages | `found family`, `famille choisie`, `famille de coeur` | found family |
| 27 | chosen-one | L'élu | Chosen one | personnages | `chosen one`, `l'elu`, `la prophetie` | chosen one |
| 28 | reluctant-hero | Héros malgré lui | Reluctant hero | personnages | `reluctant hero`, `heros malgre lui` | reluctant hero |
| 29 | unreliable-narrator | Narrateur peu fiable | Unreliable narrator | personnages | `unreliable narrator`, `narrateur (peu fiable|trompeur)` | unreliable narrator |
| 30 | villain-pov | Point de vue du méchant | Villain POV | personnages | `villain (pov|origin)`, `point de vue du mechant` | villains |
| 31 | revenge | Vengeance | Revenge | intrigue | `revenge`, `vengeance` (faible) | revenge |
| 32 | heist | Casse / braquage | Heist | intrigue | `heist`, `braquage`, `cambriolage organise` | heist |
| 33 | locked-room | Huis clos | Locked room / closed circle | intrigue | `locked room`, `huis[ -]clos`, `closed circle` | locked room mystery |
| 34 | time-loop | Boucle temporelle | Time loop | intrigue | `time loop`, `boucle temporelle` | time loop |
| 35 | dual-timeline | Double temporalité | Dual timeline | intrigue | `dual timeline`, `deux epoques`, `double temporalite` | dual timeline |
| 36 | redemption-arc | Rédemption | Redemption arc | intrigue | `redemption`, `redemption arc` | redemption |
| 37 | coming-of-age | Roman d'apprentissage | Coming of age | intrigue | `coming[ -]of[ -]age`, `roman d'apprentissage` | coming of age |
| 38 | romantasy | Romantasy | Romantasy | imaginaire | `romantasy` | romantasy |
| 39 | magic-academy | École de magie / dark academia | Magic school / dark academia | imaginaire | `magic school`, `ecole de magie`, `dark academia`, `academy` | magic school |
| 40 | fated-mates | Âmes sœurs destinées | Fated mates | imaginaire | `fated mates?`, `mate destine`, `ames soeurs` | fated mates |

Notes de maintenance: motifs « faibles » (small-town, revenge, academy, hockey, mafia) ne comptent qu'avec AU MOINS un second indice (genre « Romance » ou 2 occurrences) pour limiter les faux positifs; le champ `strong?: boolean` (défaut vrai) pilote cette règle. Les motifs sont testés contre `norm()` (sans accents, apostrophes simples).

Graines (indicatives, à valider avec `resolveBook` au début du lot; les titres cités sont ceux vus dans les mesures, jamais supposés trouvés): enemies-to-lovers: Icebreaker (Hannah Grace), Twisted Hate (Ana Huang), The Hating Game (Sally Thorne), Beautiful Bastard (Christina Lauren); slow-burn: Twisted Hate, The Spanish Love Deception (Elena Armas), Love on the Brain (Ali Hazelwood); found-family: The Foxhole Court (Nora Sakavic), Legends & Lattes (Travis Baldree); fake-dating: Funny Story (Emily Henry), The Love Hypothesis (Ali Hazelwood); dark-romance: Corrupt (Penelope Douglas); romantasy: Fourth Wing (Rebecca Yarros), A Court of Thorns and Roses (Sarah J. Maas), The Cruel Prince (Holly Black). 6 à 10 graines pour les 15 premiers tropes; les autres n'en ont pas au départ.

### 5.2 Détection pour une fiche (`src/lib/tropes.ts`, fonctions pures)

- `detectTropes({ title, description, genres, subjects }): TropeMatch[]` = `{ slug, source: "text" | "subject" | "seed" }`, au plus 6, dédoublonnés; `text`: motif dans titre + description; `subject`: un sujet/genre Open Library égal à `olSubject` ou à un alias; `seed`: le livre figure dans les graines d'un trope (`isSeed(title, authors)` via `norm(titre)|nom de famille`, comparaison aussi avec le titre français connu dans `EditionLink`).
- Intégration: `build()` de `aggregate.ts` ajoute `tropes?: string[]` (slugs) à `MergedBook` (aucune requête réseau de plus: description, genres et sujets déjà fusionnés). Les sujets Open Library arrivent déjà dans `genres` via `workDetails`; les tropes détectés restent absents de la liste de genres affichée pour ne pas doubler.
- Mesure de rappel à ne pas promettre: texte seul = 1/20 sur les best-sellers, ~25 % sur l'autoédité (section 1.3); `seed` et étiquettes personnelles complètent.

### 5.3 Sur la fiche (2a)

- Composant `TropeTags` (sous `GenreTags`, section « Tropes et thèmes », `<ul aria-label="Tropes et thèmes">`): chaque trope est un LIEN `<a>` vers `/?trope=<slug>` (pastille identique à `GenreTags`, hauteur de cible 44 px via marge de clic, focus visible). Libellé selon la langue (`fr` si `br_lang=fr`, sinon `en`). La section est ABSENTE s'il n'y a aucun trope (pas de titre vide).
- Étiquettes personnelles (2b): bouton « + Ajouter un trope » dans `BookActions` (liste déroulante filtrable du catalogue, annonce `aria-live`); chaque étiquette personnelle porte une croix de retrait (`aria-label="Retirer le trope <libellé>"`) et s'affiche avant les tropes détectés; `source` visible par un petit soulignement + texte alternatif « ajouté par vous ».

Modèle (2b):

```prisma
model BookTag {
  id        String   @id @default(cuid())
  userId    String
  bookId    String
  slug      String   // slug du catalogue (pas de saisie libre au départ)
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  book      Book     @relation(fields: [bookId], references: [id], onDelete: Cascade)

  @@unique([userId, bookId, slug])
  @@index([userId, slug])
}
```

```sql
CREATE TABLE "BookTag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookTag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookTag_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BookTag_userId_bookId_slug_key" ON "BookTag"("userId", "bookId", "slug");
CREATE INDEX "BookTag_userId_slug_idx" ON "BookTag"("userId", "slug");
```

API: actions `tag-add` / `tag-remove` (`ref`, `slug` validé contre le catalogue) dans `/api/library` (même schéma d'erreurs). Fusion de doublons: `mergeBookInto` déplace les `BookTag` comme `ChapterRead` (unique `userId_bookId_slug`). Un trope personnel alimente aussi la page `/?trope=<slug>` sous « Dans vos livres » (les livres de l'utilisateur étiquetés) AVANT les suggestions.

### 5.4 Recherche et rangées par trope (2c)

- `/?trope=<slug>` (page Découvrir): titre « <libellé> », rangée « Dans vos livres » (étiquettes personnelles + livres dont la détection `text/seed` est connue en base si disponible), puis `tropeRow(slug, lang)`.
- `tropeRow(slug, lang)` (`src/lib/providers/tropes.ts`), cache `cachedList("trope-<slug>-<lang>", …, { ttl: 7 jours })`:
  1. Graines résolues (`resolveBook`), converties en français par `findFrenchEditions` quand `lang === "fr"` (lot 3).
  2. Si `olSubject`: `GET /search.json?q=subject:"<olSubject>"&fields=key,title,author_name,cover_i,ratings_count,language&limit=30&sort=rating` (tri par popularité), en mode `fr` convertis (3.3) ; leur `language` contenant `fre` aide à prioriser (édition française confirmée).
  3. Google (mode `fr` ou `all`): les `queriesFr` (2 pages × 20) puis filtrage 1.3 (`language=fr`, ISBN FR, couverture, description ≥ 200) ET confirmation par motif du trope (les « confirmés »).
  4. `uniqueBooks`, tri: graines d'abord (ordre curé), puis sujets OL par nombre de notes, puis confirmés Google par date récente; 20 livres maximum; `min = 3`, sinon message « Peu de livres trouvés pour ce thème pour l'instant. »
  - Budget: ≤ 3 requêtes Google + 1 Open Library par trope et par semaine, plus les conversions (déjà en base après la première fois).
- Recherche texte: dans `page.tsx`, si `matchTrope(q)` (comparaison normalisée avec `fr`, `en`, `slug`, `aliases`) trouve un trope, une puce « Voir le thème <libellé> » apparaît AU-DESSUS des résultats et renvoie vers `/?trope=<slug>`. La recherche normale continue (avec la requête d'origine). Pas de réécriture silencieuse de la requête.
- Accueil: nouvelle rangée de puces « Par thème » (`TropeChips`, défilement horizontal, chaque puce = lien `<a>` de 44 px de haut) avec les 12 tropes les plus utiles au départ (ceux avec graines); page `/?trope=` pour les autres via la recherche.
- Mode `fr` et trope sans livre français suffisant: la page affiche les livres anglais convertis; sinon seulement l'indication « Résultats surtout en anglais » avec un lien « Voir aussi toutes les langues » (bascule `setLang("all")`).

### 5.5 Tests Vitest

Fixtures réduites (à capturer au début du lot par `curl`):

- `ol-subject-enemies-to-lovers.json`: 6 œuvres réelles (Corrupt, Culpa mía, Icebreaker, Heated Rivalry, Alchemised, Twisted Hate) avec `language`, `ratings_count`.
- `google-fr-trope-fake-dating.json`: 6 volumes (Funny Story, Amoureuse de mon faux petit ami, The Fake Boyfriend Deal, un ouvrage hors sujet, un volume anglais, un volume sans ISBN FR).
- Descriptions de fiches (texte simple, pas besoin de JSON): Funny Story (fake dating + grumpy sunshine), Fourth Wing (aucun trope), un résumé autoédité contenant « enemies to lovers » et « slow burn ».

Tests (`src/lib/tropes.test.ts`, `src/lib/providers/tropes.test.ts`, `src/data/tropes.test.ts`):

1. Catalogue: 40 entrées, slugs uniques en kebab-case, libellés FR/EN non vides, motifs compilables, aucune collision d'alias entre deux tropes, `queriesFr ≤ 2`, graines au format `[titre, auteur]` non vides.
2. `detectTropes`: positifs FR et EN (avec accents et tirets: « ennemis à amants », « enemies-to-lovers », « Slow-burn »); NÉGATIFS: « enemies » seul, « the enemy lines », « burn after reading » ne déclenchent pas; motifs faibles seuls (« hockey ») ne comptent pas sans second indice; limite de 6; sources `text`/`subject`/`seed` correctes; description vide OK.
3. `matchTrope`: « Enemies to Lovers », « ennemis à amants », « enemies-to-lovers », « slow burn » -> bons slugs; « romance » -> aucun (trop générique); casse/accents ignorés.
4. `tropeRow` avec `fetch` simulé: graines résolues dans l'ordre; sujets OL triés par `ratings_count`; confirmation Google rejette le livre hors sujet, le volume anglais et le volume sans ISBN FR; dédoublonnage entre sources; Open Library en panne (503) -> la rangée est quand même construite avec les deux autres sources; tout en panne -> liste vide sans exception; cache (second appel sans réseau).
5. `BookTag` (db simulée): ajout idempotent, slug hors catalogue refusé, propriétaire seulement, fusion de doublons déplace les étiquettes sans violer l'unicité.
6. Zod: `tag-add`/`tag-remove`.
7. `build()` (`aggregate.test.ts`): le livre fusionné porte `tropes` issus de la description d'une source et du sujet de l'autre, sans doublon.

### 5.6 Risques

- Faux positifs textuels: motifs bornés + règle « second indice » + test négatif; l'utilisateur peut retirer un trope personnel mais pas un trope détecté: ajout d'une action « Ce trope est faux » (masque `slug` pour ce livre, ligne `BookTag` avec `slug = "!<slug>"` à éviter: préférer `hidden Boolean` dans `BookTag`; à trancher à l'implémentation).
- Rangées de tropes dominées par l'autoédition et par l'anglais: d'où graines curées et conversion; 2c ne sort qu'après 3a.
- Open Library: sujets de tropes très inégaux (276 / 54 / 39 œuvres); un trope sans sujet n'a que graines + Google.
- Couverture des fiches: ne PAS promettre « tous les livres ont leurs tropes » (mesure: 1/20 pour les best-sellers).

### 5.7 Taille et découpage

- 2a (S/M): catalogue, `detectTropes`, `tropes` dans `MergedBook`, `TropeTags` (liens vers la recherche existante `/?q=<libellé>` en attendant 2c). ~250 lignes + tests.
- 2b (M): `BookTag`, actions API, UI d'ajout/retrait, fusion de doublons.
- 2c (M/L): `/?trope=`, `tropeRow`, puces d'accueil, puce dans la recherche, bascule de langue.

### 5.8 Validation manuelle

1. Ouvrir 10 fiches de romance/fantasy variées: noter combien affichent un trope (attendu faible sur les best-sellers: c'est la mesure); ajouter à la main « Ennemis devenus amants » sur Fourth Wing: la pastille apparaît, la croix la retire.
2. Cliquer la pastille: Découvrir affiche « Ennemis devenus amants », « Dans vos livres » contient Fourth Wing, puis au moins 8 livres suggérés.
3. Rechercher « enemies to lovers » puis « ennemis à amants »: la puce « Voir le thème » apparaît dans les deux cas.
4. Mode Français: au moins la moitié des livres suggérés sont des éditions françaises (couverture et titre français).
5. Couper Open Library: la rangée reste construite (graines + Google), sans message d'erreur.

## 6. Ordre recommandé

1. Lot 3a (conversion en français + rangées converties): c'est la demande la plus forte et elle fournit la brique réutilisée ailleurs.
2. Lot 1a (page de liste, description, retrait, mosaïque): peu risqué, très visible.
3. Lot 2a (tropes sur les fiches, liens vers la recherche) puis 2b (étiquettes personnelles): rapide, répond au « pas dans la fiche ».
4. Lot 3b (genres Apple FR, nouveautés durcies) et 1b (`ListPicker`, bouton « + », doublons d'édition).
5. Lot 2c (rangées et pages par trope, puces d'accueil, puce de recherche).
6. Lots 1c et 3c (thèmes de départ, ordre manuel optionnel, édition originale).

Chaque lot se livre seul (aucune dépendance descendante sauf 2c -> 3a). Les migrations sont indépendantes: `EditionLink` (3a), colonnes `Shelf` (1a), `BookTag` (2b).

## 7. Critères d'acceptation globaux

- `npm test` vert, aucun test n'appelle le réseau (vérifiable: `fetch` est simulé dans chaque fichier, aucune variable d'environnement de clé requise).
- Aucune clé d'API dans le code ni les fixtures (les URL de fixtures sont nettoyées de `key=…`).
- `npx tsc --noEmit` et lint sans nouvelle erreur.
- Mode Français: chaque rangée de Découvrir affiche des livres dont les fiches s'ouvrent en moins de 3 s après le premier chargement (cache chaud).
- Aucune régression du mode « Toutes les langues », de la synchro Goodreads (listes importées) ni des chapitres/notes.

## 8. Décisions que l'utilisateur peut trancher (choix par défaut déjà posé)

1. Livres sans édition française en mode Français: écartés (défaut) ou gardés avec mention « en anglais ».
2. Étape « requête libre » de la conversion (`ALLOW_FREE_QUERY`): activée (défaut, gain de 10 points environ de couverture sur l'échantillon, au prix de rares faux positifs).
3. Tropes personnels: catalogue fermé de 40 (défaut) ou saisie libre.
4. Renommage des listes importées de Goodreads: interdit (défaut) ou autorisé avec rupture du lien de synchro.
5. Budget Google journalier: 600 appels (défaut).
6. Ordre manuel dans les listes (1c): plus tard (défaut).
