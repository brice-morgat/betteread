# Étude des applications proches de BetterRead

Statut: étude produit, aucun code. Date de recherche: 6 déc. 2026.
Méthode: recherches web en mode standard (fiches App Store / Google Play, articles de presse, blogs). Aucune application n'a été installée ni testée à la main.

Légende de fiabilité:
- **[V]** vérifié: annoncé par la fiche officielle de l'application ou répété par plusieurs sources.
- **[S]** source unique ou tierce (blog, comparatif): plausible, à recouper.
- **[H]** hypothèse: déduction ou connaissance générale non confirmée par cette recherche. À vérifier avant de s'en servir.

Ce ne sont pas des concurrents directs: BetterRead est une PWA privée de suivi de lecture pour quelques proches. Elles servent d'inspiration.

Limite honnête de l'étude: les pages des applications elles-mêmes (sites officiels) n'ont pas été toutes lues; la recherche a surtout remonté des fiches de magasins d'applications et des comparatifs. Les détails d'interface mobile (section 3) sont donc en grande partie **[H]** et doivent être contrôlés en installant chaque application 10 minutes, en particulier Fable et StoryGraph.

## 1. Fiches

### 1.1 Fable (priorité: discussions par chapitre, clubs)
- Public / pays: lecteurs anglophones surtout, clubs de lecture en ligne **[S]**. Application iOS et Android.
- Modèle économique: application gratuite avec achats intégrés d'après les fiches de magasins **[V]**; le contenu payant exact n'a pas été établi **[H]**.
- Social **[V]** (fiches App Store et Google Play): clubs de lecture par milliers; discussions organisées en « salles de chapitre » sans spoiler (et salles d'épisode pour les séries TV); on lit à son rythme ou en suivant des jalons proposés par le club; des questions de discussion intégrées au livre; on voit comment les autres réagissent.
- Spoilers: le principe est que la salle d'un chapitre est tenue à part, donc on lit les échanges chapitre par chapitre. Le mécanisme exact (verrou, déverrouillage au fur et à mesure) n'est pas détaillé par les sources **[H]**: probablement la salle s'ouvre quand on atteint le jalon.
- Mise en place par l'équipe: des avis disent que le support a préparé les discussions de chapitre d'un titre à la demande **[S]**. À l'échelle de BetterRead, c'est l'inverse: chaque utilisateur donne lui-même le nombre de chapitres.
- Import Goodreads: non établi **[H]** (importer ses livres semble possible mais non confirmé).
- Points forts: la discussion est attachée au bon endroit du livre, donc pas de spoil par construction; convivial; clubs.
- Limites citées **[S]**: lenteurs et chargements longs, avis disant que les fonctions utiles manquent par rapport aux statistiques et clubs.
- Sources: https://apps.apple.com/us/app/fable-books-tv/id1488170618 ; https://play.google.com/store/apps/details?id=co.fable.fable

### 1.2 StoryGraph (priorité: avis détaillés, mood, content warnings)
- Public / pays: international, anglophone, alternative à Goodreads **[V]** (articles de presse).
- Modèle: gratuit avec offre payante « Plus » (statistiques avancées, filtres); prix d'environ 5 $/mois vu dans un agrégateur **[S]**, non confirmé officiellement.
- Social: lectures en commun (« buddy reads ») avec verrou de spoiler: les commentaires d'un participant ne sont visibles qu'à ceux arrivés au même point du livre **[S]**; suivi d'amis **[H]**.
- Avis: avis détaillés avec humeurs (mood), rythme, avertissements de contenu classés mineur / modéré / graphique, ajoutés par les lecteurs et les auteurs **[S]**.
- Import Goodreads **[V]** (fiche App Store): importe lu, en cours, à lire, abandonné; les étagères personnalisées deviennent des étiquettes. Un avis le qualifie de pas direct mais pas difficile **[S]**.
- Points forts: recommandations par humeur, statistiques lisibles, verrou de spoiler dans les lectures communes.
- Limites **[H]**: une partie des fonctions est derrière « Plus »; moins de monde que Goodreads.
- Sources: https://apps.apple.com/app/1570489264 ; https://bookriot.com/?p=468272 ; https://www.codaone.ai/tools/storygraph/

### 1.3 Hardcover (priorité: API, journal de lecture)
- Public / pays: anglophone, réseau social de lecteurs, alternative à Goodreads **[V]**.
- Modèle: application et site gratuits; abonnement de soutien existe **[H]**.
- Social **[V]** (fiche App Store): réseau pour suivre ce que l'on lit, profils publics (adresse du type hardcover.app/@nom), notes sur 5 avec demi-étoiles, avis, objectifs et statistiques.
- API **[S]**: API GraphQL gratuite, accès par clé personnelle; limites de débit et profondeur de requête citées par un annuaire tiers (60 requêtes/min, 30 s, profondeur 3) à vérifier dans la doc officielle (https://docs.hardcover.app). État de la recherche par titre: sources contradictoires.
- Journal de lecture: suivi de progression avec journal d'événements de lecture **[H]**.
- Import Goodreads et StoryGraph **[V]**.
- Points forts: données ouvertes, import, interface appréciée.
- Limites **[S]**: lenteurs, plantages signalés dans les avis.
- Déjà présent dans BetterRead comme fournisseur (`ExternalRef.provider = "hardcover"`).
- Sources: https://apps.apple.com/us/app/hardcover-app/id1663379893 ; https://docs.hardcover.app ; https://dev.to/emma/fun-with-hardcovers-book-api-a-quick-reference-17h

### 1.4 Babelio (priorité: communauté francophone, critiques, citations)
- Public / pays: France et francophonie, lancé en 2007, environ 1,2 million de membres selon Livres Hebdo (chiffre possiblement daté) **[S]**.
- Modèle: inscription et usage gratuits **[S]**; services aux bibliothèques (Babelthèque) **[S]**.
- Social **[S]**: critiques, extraits, citations, notes; commentaires et « j'aime » sur les contributions; badges; amis; gestion des spoilers dans les critiques; brouillons de critique; critiques de presse affichées à côté des fiches depuis 2015.
- Import Goodreads: non établi **[H]**.
- Points forts: la communauté et la masse de critiques en français; les citations.
- Limites: critiques souvent personnelles plutôt que professionnelles **[S]**; interface et rythme de fonctionnalités jugés datés **[H]**.
- Sources: https://apps.apple.com/FR/app/id1449315145 ; https://en.wikipedia.org/wiki/Babelio ; https://www.livreshebdo.fr/article/lecteurscom-babelio-gleeph-les-internautes-sont-ils-les-nouveaux-critiques

### 1.5 Gleeph (priorité: français, tropes, listes)
- Public / pays: France, réseau social de lecteurs et de librairies, données Electre **[V/S]** (fiche et Livres Hebdo).
- Modèle: gratuit avec achats intégrés **[V]** (fiche App Store).
- Social: profils personnalisables, messagerie, recommandations d'après les livres aimés **[S]**. Un article ancien dit que les listes thématiques n'existaient pas encore **[S]**; l'état actuel (tropes, listes, abonnements) n'a pas été retrouvé **[H]**.
- Import Goodreads: non établi **[H]**.
- Points forts: français, lien avec les librairies.
- Limites: informations insuffisantes dans cette recherche.
- Sources: https://apps.apple.com/FR/app/id1193955842 ; https://www.livreshebdo.fr/article/teste-gleeph-le-reseau-social-autour-du-livre-et-des-librairies

### 1.6 Bookmory (priorité: suivi, statistiques)
- Public / pays: international, outil de suivi individuel **[V]**.
- Modèle: gratuit avec Premium (environ 3,49 $/mois ou 30,99 $/an aux États-Unis, d'après fiche et blog) **[V/S]**. Le contenu du Premium varie selon les sources (sans pub, synchro entre appareils, thèmes, statistiques illimitées, extraction de texte) **[S]**.
- Fonctions **[V]**: minuteur de lecture, pages lues, calendrier, statistiques mensuelles et annuelles, objectifs quotidiens et annuels, séries (streaks), notes, scanner de code-barres, bilan annuel en décembre.
- Social: peu ou pas de social **[H]**.
- Import Goodreads: non établi **[H]**.
- Points forts: stats et suivi quotidien, simplicité. Limites: options payantes, social absent.
- Sources: https://apps.apple.com/us/app/id1515533482 ; https://bookriot.com/bookmory-review ; https://makeheadway.com/blog/bookmory-review

### 1.7 LivreAddict (orthographe officielle: Livraddict)
- Public / pays: France, communauté et forum **[V]**.
- Modèle: consultation sans inscription possible (FAQ) **[V]**; modèle économique non établi **[H]**.
- Social: forum avec fils « Suivis lecture », club de lecture mensuel avec lecture commune, questions à la communauté avant un achat **[S]**.
- Application mobile: non documentée par cette recherche **[H]**.
- Import Goodreads: non établi **[H]**.
- Sources: https://www.livraddict.com/forum/viewforum.php?id=2 ; https://livraddict.com/faq.php ; https://tool-advisor.fr/blog/application-lecture/

## 2. Tableau comparatif

Oui = vérifié ou source concordante; (s) = source unique; ? = non établi; Non = absent d'après les sources.

| Critère | Fable | StoryGraph | Hardcover | Babelio | Gleeph | Bookmory | Livraddict |
|---|---|---|---|---|---|---|---|
| Langue principale | EN | EN | EN | FR | FR | multi | FR |
| Modèle | gratuit + achats (s) | gratuit + Plus | gratuit | gratuit | gratuit + achats | gratuit + Premium | ? |
| Avis / notes | ? | Oui, détaillés | Oui (demi-étoiles) | Oui, critiques | ? | notes perso | Oui |
| Commentaires / réponses | Oui (salles) | ? | ? | Oui (s) | messagerie (s) | Non | forum |
| Discussions par chapitre | Oui, cœur du produit | partiel (lecture commune) | ? | Non | ? | Non | Non |
| Clubs de lecture | Oui | lectures communes | ? | ? | ? | Non | Oui (mensuel) |
| Spoilers | salles par chapitre | verrou de progression (s) | ? | balise dans critiques (s) | ? | Non | ? |
| Messages privés | ? | ? | ? | ? | Oui (s) | Non | forum |
| Profils | ? | Oui | Oui, publics | Oui | Oui | Non | Oui |
| Fil d'actualité | ? | ? | Oui (s) | Oui (s) | ? | Non | forum |
| Suivi d'amis | ? | Oui (?) | Oui | Oui (amis) | Oui | Non | ? |
| Import Goodreads | ? | Oui | Oui | ? | ? | ? | ? |
| API | ? | Non | Oui (GraphQL) | Non | ? | Non | Non |
| Points forts | chapitres | mood, avertissements | données, import | communauté FR | FR + librairies | statistiques | communauté FR |

## 3. UX mobile (iPhone, PWA)

Rappel: faute d'installation des applications, ce qui suit mêle **[V]** (fiches) et **[H]**. À valider par une prise en main courte de chaque application avant de figer les maquettes.

| Thème | Ce que l'on sait / suppose | Enseignement pour BetterRead |
|---|---|---|
| Navigation | Applications de lecture grand public: barre d'onglets en bas (Accueil, Bibliothèque, Découvrir, Profil) **[H]** | Barre basse, 4 à 5 entrées max, zone de pouce. BetterRead a déjà une navigation; y ajouter « Social » avec pastille |
| Fiche livre | Couverture + statut + note + onglets ou sections (infos, avis, notes) **[H]** | Une colonne, sections repliables, boutons d'action fixes en bas si utile |
| Discussions par chapitre | Fable: salles par chapitre, jalons, questions intégrées **[V]** (fiche). L'accès se fait depuis le lecteur ou la liste de chapitres **[H]** | Ouvrir la discussion depuis le carré de chapitre (déjà prévu), dans une feuille modale plein écran; pastille de non lus sur le carré |
| Saisie des messages | Champ en bas de l'écran collé au clavier, bouton envoyer à droite **[H]** (convention des messageries) | Champ de réponse en bas de la feuille, envoi par un bouton de 44 px, brouillon conservé |
| Spoilers | Babelio: case/balise à la rédaction **[S]**; Fable/StoryGraph: verrou par progression **[S]** | Double protection: verrou par chapitre lu (structurel) + masquage manuel des passages (balise). La barre d'outils doit tenir au-dessus du clavier |
| Fil d'actualité | Liste verticale de cartes courtes, défilement infini **[H]** | Cartes d'une ligne ou deux, pagination par bouton « Voir plus » (plus simple pour le lecteur d'écran) |
| Profil | En-tête avec photo ronde, description, compteurs **[V]** (Hardcover profils) | Photo ronde 80 px, deux lignes de description, pas de statistiques sociales |
| Plaintes mobile | Lenteurs et plantages (Hardcover, Fable) **[S]** | Pagination, requêtes légères, rien de bloquant au chargement |

### Recommandations d'écrans mobiles pour BetterRead
1. **Barre basse**: Accueil, Listes, Chercher, Social (pastille de non lus), Réglages/Profil.
2. **Écran Social**: onglets « Fil » et « Amis », une colonne, cartes de 64 px minimum, pas de tableau.
3. **Fiche livre**: les carrés de chapitres restent la porte d'entrée; un tap ouvre la feuille « Chapitre 3 » avec trois blocs: ma note + mon avis, la discussion des amis, mes notes privées.
4. **Feuille modale (bottom sheet)** pour: réponse à un avis, écriture d'un avis de chapitre, partage de l'avis final. Hauteur 90 % de l'écran, poignée de fermeture, bouton « Fermer » de 44 px, `Échap` et geste vers le bas, focus piégé.
5. **Saisie**: champ en bas de la feuille, barre d'outils au-dessus du clavier (utiliser `visualViewport` pour suivre le clavier iOS), bouton « Spoiler » toujours visible, aperçu en un tap.
6. **Profil**: page dédiée (photo, description, livres récents partagés), modification en feuille.
7. **Jamais**: colonnes denses, survol requis, boutons < 44 px, défilement horizontal.

## 4. Ce qu'il faut COPIER, ADAPTER, ÉVITER

Contexte BetterRead: usage privé entre proches, pas de modération lourde, français d'abord, mobile d'abord.

COPIER
- Discussions rattachées au chapitre (Fable): c'est exactement la demande.
- Verrou de spoiler selon la progression (StoryGraph, Fable): déjà décidé pour les chapitres.
- Import Goodreads (StoryGraph, Hardcover): déjà fait, ne pas le casser.
- Profils simples avec photo ronde (Hardcover, Babelio).
- Citations comme contenu à part entière (Babelio): déjà présent via `isQuote`.

ADAPTER
- Clubs de lecture: devient « lire le même livre avec mes amis », sans salle publique ni organisateur; les jalons viennent des chapitres de chacun.
- Spoilers par balise (Babelio): version à balise `||texte||` avec barre d'outils, plus option « tout l'avis est un spoiler ».
- Avertissements de contenu (StoryGraph): version légère, éventuellement un champ libre dans l'avis; pas de base collective.
- Fil d'actualité (Goodreads, Hardcover): événements courts, sans texte d'avis, privés par défaut.
- Statistiques (Bookmory): réutiliser les objectifs existants; pas de minuteur.
- Condensé de fin de livre: assemblage de ses propres notes par chapitre (aucune application étudiée ne le fait de façon documentée **[H]**).

ÉVITER
- Annuaire public d'utilisateurs, recherche d'inconnus, badges, classements, « j'aime » en masse.
- Modération communautaire, avis de presse, catalogue collectif de tags.
- Messagerie privée séparée (les discussions sur le livre suffisent).
- Abonnement payant ou publicité.
- Écrans denses et colonnes multiples (lenteurs et complexité reprochées à plusieurs applications).
- Dépendance à un service d'IA obligatoire pour le condensé.
