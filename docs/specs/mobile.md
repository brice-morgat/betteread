# Spec: BetterRead mobile-first (iPhone, PWA)

Statut: proposition, aucun code de production écrit. Date: 2026-12-06.
Cible: iPhone (Safari et PWA installée), largeurs 360 à 430 px, avec encoche / Dynamic Island et barre d'accueil.
Principe: le mobile est l'écran de référence; l'application doit aussi être excellente sur tablette (iPad portrait et paysage) et PC. Trois familles de breakpoints (téléphone, tablette, bureau) sont définies en section 3.8, qui complète et prime sur les mentions «desktop centré» du reste du document.

Méthode de l'audit: lecture du code et des classes Tailwind uniquement. Aucun navigateur headless n'est installé dans le projet (ni playwright ni puppeteer; Chrome 159 existe sur la machine mais sans pilote), et rien n'a été lancé: pas de captures, pas de build de test. Les constats de rendu sont donc déduits du code et à confirmer sur iPhone (voir section 7). Le fichier `docs/etude-apps.md` n'existait pas à la fin de ce travail; l'inspiration des apps de référence (Fable, StoryGraph, Hardcover, Gleeph, Babelio, Bookmory) se limite ici au motif commun «barre d'onglets basse + feuilles modales + couvertures en grille/rangées».

---

## 1. État actuel (ce qui existe déjà)

- Une barre d'onglets basse existe déjà (`src/components/Nav.tsx:40`, `md:hidden`): 3 onglets Découvrir / Mes listes / Réglages, icônes en glyphes texte (◎ ☰ ⚙), `pb-[env(safe-area-inset-bottom)]`. Au-dessus de 768 px: barre latérale `w-56` (`Nav.tsx:20`) + `md:pl-56` (`(app)/layout.tsx:13`).
- Contenu: `<main className="mx-auto max-w-6xl px-5 pt-6 pb-24 md:pb-10">` (`(app)/layout.tsx:16`).
- Rangées horizontales avec `snap-x` et `-mx-5 px-5` (`BookBrowser.tsx:33`, `lists/page.tsx:62`): bonne base.
- Feuille modale partielle: `BookPanel` dans `BookBrowser.tsx:107` (`items-end`, `max-h-[88dvh]`, `rounded-t-2xl`), mais sans poignée, sans safe-area, sans verrouillage du défilement, fermeture seulement par clic sur le fond ou Échap.
- Déjà bien: `min-h-dvh` (layout racine, AuthForm), `CollapsibleSection` (`min-h-11`), `ChapterSquare` 44 px, `ChapterSetup` (`h-11`, `text-base`), champ de recherche `text-base`, champs de `AuthForm` `text-base`, brouillon d'avis en localStorage, file d'attente hors ligne, service worker (pages `/lists` et `/book/*`).
- Tailwind: breakpoints par défaut (`sm` 640, `md` 768, `lg` 1024). Une grande partie de l'UI utilise `text-sm` (14 px) partout.

---

## 2. Problèmes classés par gravité

### Critique (casse l'usage ou la sensation d'appli)

| # | Où | Problème | Pourquoi |
|---|---|---|---|
| C1 | `src/app/layout.tsx:19-23` (`generateViewport`) | Pas de `viewportFit: "cover"`. Conséquence: `env(safe-area-inset-*)` vaut 0 et le `pb-[env(safe-area-inset-bottom)]` de `Nav.tsx:40` ne fait rien. Aucun contrôle explicite du comportement standalone. | La barre basse et les toasts ne sont pas calés sur la barre d'accueil; dès qu'on passera en `cover` (nécessaire pour une vraie appli plein écran), tout ce qui est `fixed` sans marge de sécurité sera sous l'encoche ou la barre d'accueil. |
| C2 | `SyncManager.tsx:80,88` | Bandeaux `fixed inset-x-0 top-0` sans `padding-top: env(safe-area-inset-top)`. | En PWA plein écran ou avec `cover`, le texte «Hors ligne…» passe sous l'heure/l'encoche et devient illisible. Aujourd'hui masque la zone du haut de page sans décaler le contenu. |
| C3 | Champs `text-sm` (14 px): `BookActions.tsx:100` (nouvelle liste), `ProgressControl.tsx:69` (page), `NoteComposer.tsx:68,78,91` (note, page, chapitre), `NotesPanel.tsx:150` (édition), `ReviewEditor.tsx:133` (avis, `text-sm`), `ListsManager.tsx:174` (nouvelle liste), `GoodreadsConnect.tsx:148`, `GoodreadsTransfer`, et `ReadingGoalCard.tsx:89` (déjà `text-base`, OK). | Tout champ < 16 px déclenche le zoom automatique d'iOS Safari au focus: la page zoome, se décale, et ne revient pas toujours. | Le pire cas est la saisie de notes et d'avis (usage principal) et la progression. |
| C4 | `ProgressControl.tsx:48-57` (curseur `h-2`) | Curseur `type="range"` de 8 px de haut, `accent-accent`. Cible tactile ~20 px; le doigt masque la valeur; défilement vertical qui interfère. | Précision et frustration sur l'action la plus fréquente (mettre à jour sa progression). Pas de pas ±1 / ±10 pages, pas de saisie «page en cours» rapide. |
| C5 | Clavier virtuel: `BookBrowser.tsx:107-110` (`fixed inset-0`, `max-h-[88dvh]`), `NoteComposer` dans `ReadingCard` (`autoFocus`), `ReviewEditor` en bas de la fiche. | Sur iOS, `dvh` ne diminue pas à l'ouverture du clavier (le visual viewport rétrécit, pas le layout viewport). Une feuille ancrée en bas voit son bouton «Ajouter» masqué par le clavier; `autoFocus` ouvre le clavier d'emblée. L'avis en `rows={8}` oblige à défiler sous le clavier. | Impossible de voir le champ et son bouton en même temps. |

### Majeur (gêne forte)

| # | Où | Problème | Pourquoi |
|---|---|---|---|
| M1 | `book/[id]/page.tsx:62-64` | Fiche: `grid md:grid-cols-[240px_1fr]`; en mobile couverture `w-48` (192 px) seule en haut, puis titre `text-3xl` (30 px), puis tout en une colonne très longue. Aucune action collante: pour changer de statut ou la progression après avoir lu le résumé, il faut remonter. Titre long: `text-3xl` sans `break-words`/`text-balance`/clamp. | Le haut de la fiche mange ~420 px avant la première action utile (statut à ~500 px). |
| M2 | `BookActions.tsx:35-47` | Segments statut `px-4 py-2 text-sm` ≈ 36 px de haut (< 44). `inline-flex` sans `w-full`: trois boutons étroits, pas répartis. Libellé «Commencer» vs «En cours» change la largeur. | Cible tactile sous 44 px, boutons mal alignés sur 350 px. |
| M3 | `BookActions.tsx:63-93` | Ajout à une liste: bouton `py-2 text-sm`, panneau déplié en ligne (pousse le contenu), cases à cocher natives `<input type="checkbox">` 13-16 px, ligne `text-sm` sans zone cliquable de 44 px, champ «Nouvelle liste» `px-2 py-1 text-sm` (~28 px). | Case minuscule, zoom iOS (C3), le panneau déplie sous le doigt et déplace la page. À convertir en feuille. |
| M4 | `ProgressControl.tsx:69,78` | Champ page `w-20 ... py-1` (~28-32 px) et bouton «Terminé ✓» `px-3 py-1` (~28 px). | Cibles trop petites; action irréversible adjacente à un champ. |
| M5 | `NoteComposer.tsx:70-102`, `ReadingCard.tsx:46-66` | Ligne de contrôles `text-sm`: Page (`w-20 py-1`), Chapitre (`w-16 py-1`), case «Citation» native, bouton `py-1.5` (~32 px) qui passe à la ligne et se met à droite. Liens «+ Ajouter une note» / «Voir mes notes» sans `min-h` (~20 px de haut), placés en ligne avec `ml-4`. | Cibles trop petites et serrées; la composition de note est le geste le plus répété. |
| M6 | `NotesPanel.tsx:125-141` | Boutons «Modifier» / «Supprimer» en `text-xs` collés, sans padding, à droite de l'en-tête de note (`ml-auto flex gap-3`); «Supprimer» à côté de «Modifier» (risque de frappe fautive, destructif). Édition: `px-2 py-1` (ni 16 px ni 44 px). | Cibles ~14 px de haut, action destructrice sans confirmation visible dans le code lu. |
| M7 | `ReviewEditor.tsx:112-124` | Étoiles `text-3xl leading-none` sans padding: ~30 px de large, séparées de 4 px (`gap-1`); au mieux 30x30. Boutons «Enregistrer», «Insérer mes notes», «Copier… Goodreads» `px-4 py-2`/`px-3 py-1.5` en rangée `flex-wrap`. Textarea 8 lignes en `text-sm`. | Étoiles trop petites et trop serrées (erreurs de note), avis rédigé dans une zone minuscule non plein écran. |
| M8 | `ListsPage` `lists/page.tsx:78-85` | En-tête `flex flex-wrap justify-between`: titre + `SyncGoodreadsButton` (`flex-col items-end`, `max-w-xs text-right text-xs`), texte d'état en `text-xs` (12 px), alignement à droite sur petit écran. | Bloc de synchro confus en haut de page, texte 12 px difficile à lire. |
| M9 | `lists/page.tsx:62-72` et `BookBrowser.tsx:33` | Rangées horizontales de couvertures sans indice de défilement (pas de couverture coupée garantie, pas de `scroll-padding`, `pb-3`), `snap-x` sans `snap-mandatory`; «Lus (N)» = potentiellement des centaines de couvertures dans un seul défilement horizontal: pas de grille ni de «Tout voir». | Une bibliothèque Goodreads de 300 livres devient impossible à parcourir sur un téléphone; pas de tri ni de filtre. |
| M10 | `Nav.tsx:40-55` | Barre basse: `text-xs` (12 px), glyphes `◎ ☰ ⚙` (rendu variable selon police, parfois en emoji sur iOS), pas de `backdrop`, 3 onglets seulement, pas de pastille de non-lus (alors que `UnreadBadge.tsx` existe), pas d'onglet «En cours». `bottom-20` des toasts de `SyncManager.tsx:135,143` suppose une barre de ~80 px. | Navigation fonctionnelle mais pas à la hauteur d'une appli native; couplage fragile avec les toasts. |
| M11 | `ChapterGrid.tsx:89`, `ChapterList.tsx:108` | Grille `grid-cols-[repeat(auto-fill,44px)] gap-2`: 6 carrés par ligne dans 350 px, avec reste de ~10 px; un livre de 40 chapitres = 7 lignes. Pas de défilement-vers-courant, pas de repère «chapitre en cours». | Acceptable (44 px), mais dense. À garder, avec marges `gap` homogènes et un repli «voir les 12 premiers». |
| M12 | `CurrentReadingCard.tsx` (page Découvrir) | Carte `p-4`, couverture `w-14` (56 px), titre, progression, + `ChapterGrid` + panneau de chapitre sous la carte: l'accueil mêle recherche, objectif, lectures en cours, puis rangées. Beaucoup de blocs avant la première rangée. | Sur 844 px de haut, on voit surtout le formulaire, LangToggle et l'objectif. |
| M13 | `AutoServerSync`, `SyncManager` | Aucun retour visuel de synchro dans l'en-tête; messages en bandeaux fixes. | Pas de place dédiée à l'état hors ligne / en attente. |

### Moyen

| # | Où | Problème | Pourquoi |
|---|---|---|---|
| N1 | `LangToggle.tsx:9` | Pastilles `px-3 py-1 text-sm` (~28 px). | Cible trop petite, placée dans l'en-tête de Découvrir. |
| N2 | `lists/page.tsx:125-130`, `ListsManager.tsx:54` | «Supprimer» en `text-xs` sans padding, à côté du titre de liste; `confirm()` natif. | Cible ~14 px et destructrice; `confirm()` fonctionne mais jure avec une appli. |
| N3 | `BookBrowser.tsx:60`, `lists/page.tsx:68`, `ReadingCard` | Effets `group-hover:-translate-y-1 shadow-lg`, `hover:text-accent`, `hover:underline`, `hover:border-accent`: sans équivalent d'état pressé; sur iOS, `:hover` colle après un tap. | État de retour tactile absent (`active:`) et survol «collant». |
| N4 | `BookBrowser.tsx:107-110` `BookPanel` | Pas de poignée, pas de glisser pour fermer, pas de `overscroll-contain`, pas de blocage du défilement de l'arrière-plan, pas de `pb-[env(safe-area-inset-bottom)]`, boutons «Voir la fiche»/«Fermer» `px-4 py-2 text-sm` en largeur auto. Pas de piège de focus. | Les boutons d'action sont sous la barre d'accueil; le fond défile derrière la feuille. |
| N5 | `GenreTags.tsx:25` | Pastilles `text-xs` `px-3 py-1`; passent à la ligne sur 3 à 4 lignes avant le bouton «+ N autres». | Occupe de la hauteur sur la fiche; défilement horizontal plus adapté. |
| N6 | `Ratings.tsx` | Pastilles de notes multiples à la ligne (4 fournisseurs possibles): 2 à 3 lignes. | Densité en haut de fiche. |
| N7 | Réglages `settings/page.tsx`, `GoodreadsConnect.tsx`, `GoodreadsTransfer.tsx`, `SyncState.tsx` | Page très longue, `text-sm` partout, boutons `px-3 py-1` / `py-1.5` (~28-32 px), cases à cocher natives avec `mt-1`, `ol list-decimal pl-5` d'étapes, `details/summary` sans `min-h`, bouton «Se déconnecter» sans séparation; l'`input type=file` n'est pas stylé (`file:` partiellement). | Tout fonctionne mais sans hiérarchie: Goodreads (technique) écrase l'apparence et la langue. |
| N8 | `ThemePicker.tsx:97` | Grille `grid-cols-2 sm:grid-cols-4`; pastilles d'accent `h-8 w-8` avec `m-1.5` (~32 px, 44 px avec marges: limite, cibles chevauchantes). | Cibles à la limite, à relever à 44 px. |
| N9 | `AuthForm.tsx` | `max-w-sm px-6 justify-center min-h-dvh`: le clavier iOS recouvre le bas, pas de `inputMode`, `autocapitalize="none"`/`autocorrect="off"`/`enterKeyHint` pour l'email, pas de bouton «afficher le mot de passe». Champs à `py-2.5` (~44 px: bon). | Les champs sont à la bonne taille, mais la saisie mobile est brute. |
| N10 | `ReadingGoalCard.tsx:114` | Navigation d'année: liens `px-3 py-1 text-sm` (~28 px). Boutons Enregistrer/Annuler `py-2 text-sm`. | Cibles courtes. |
| N11 | `ChapterRecap.tsx` | Copie via `textarea` fixe temporaire (`position: fixed`): peut déclencher le zoom/clavier sur iOS. | À vérifier; préférer `navigator.clipboard` avec secours. |

### Mineur / PWA

| # | Où | Problème |
|---|---|---|
| P1 | `layout.tsx:9` | `appleWebApp.statusBarStyle: "default"` (barre de statut blanche opaque, contenu en dessous): cohérent avec l'absence de `cover` mais fige l'apparence; en thème sombre la barre reste blanche (pas `black-translucent`). `themeColor` suit le thème, mais le statut iOS en PWA ignore `theme-color`. |
| P2 | `layout.tsx` | Aucune `icons.apple`: iOS ne trouve pas d'`apple-touch-icon` (la route `/icons/[size]` n'est référencée que par le manifeste). Icône d'écran d'accueil possiblement une capture de page. |
| P3 | `manifest.ts` | `background_color: "#faf8f5"` fixe: flash clair au lancement en thème sombre. Pas de `id`, `scope`, `orientation: "portrait"`, ni `lang`. Icône `maskable` identique à l'icône normale (fond plein couleur: OK). `theme_color` fixe `#b4532a` (non suivi). |
| P4 | `globals.css` | Pas de `-webkit-tap-highlight-color: transparent`, `touch-action: manipulation` (supprime le délai de double-tap), `overscroll-behavior` (rebond/rafraîchissement), `-webkit-text-size-adjust: 100%`, `-webkit-touch-callout`. Pas de `prefers-reduced-motion`. Pas de `scroll-padding`. |
| P5 | `public/sw.js` | Seuls `/lists` et `/book/*` sont mis en cache; `/` (Découvrir) et `/settings` ne le sont pas: ouverture hors ligne = page d'erreur 503 en texte brut, sans habillage ni lien de retour. Pas de page hors ligne dédiée, pas de pré-cache de la coque. Le cache des pages vidé à `/login` est correct (données personnelles). |
| P6 | `(app)/layout.tsx:13` | `md:pl-56` + sidebar: sur iPad portrait (≥ 768 px) la barre basse disparaît; en iPhone paysage (≥ 667 px, < 768 px) la barre basse et le contenu occupent toute la largeur, sans marge `safe-area-inset-left/right` (encoche sur le côté). |
| P7 | `BookCover.tsx` | `loading="lazy"` sans `decoding="async"`, sans `width/height` (le ratio est donné par `aspect-[2/3]`: bon, pas de décalage), `alt` répétitif «Couverture de…» dans des listes (verbosité VoiceOver). |
| P8 | `book/[id]/page.tsx:32` | Lien «← Retour» `text-sm` vers `/` toujours, au lieu de l'historique; zone ~20 px; pas d'en-tête fixe avec retour natif. |

Textes tronqués: `line-clamp-2` pour les titres de couvertures (OK), mais `Ratings`, `GenreTags` et les libellés des feuilles ne sont pas protégés par `min-w-0`/`break-words`; les titres longs de fiche (`text-3xl`) peuvent faire sauter la mise en page (mot unique long, titre de série). Auteur: `line-clamp-1` seulement.

---

## 3. Architecture mobile-first proposée

### 3.1 Cadre global

Rendu viewport (`generateViewport` dans `layout.tsx`):
- `viewportFit: "cover"`, `width: "device-width"`, `initialScale: 1`. Ne pas bloquer le zoom (`maximumScale`/`userScalable`): accessibilité; les champs à 16 px suffisent pour éviter le zoom auto.
- `appleWebApp.statusBarStyle`: `"black-translucent"` pour un vrai plein écran (le contenu passe sous l'heure); l'en-tête gère alors `pt-[env(safe-area-inset-top)]`. Alternative moins risquée pour un premier lot: garder `default` et ne traiter que le bas (voir risque R5).
- Ajouter `icons: { apple: "/icons/180" }` (étendre la route `/icons/[size]` à 180) et `manifest`: `id: "/"`, `scope: "/"`, `orientation: "portrait"`, `lang: "fr"`, `background_color` neutre (ex. la couleur du thème sombre ou un écran de démarrage `apple-touch-startup-image` facultatif).

Variables CSS à ajouter dans `globals.css` (sans nouvelle dépendance):
```
:root {
  --nav-h: 3.5rem;                       /* hauteur de la barre basse hors safe-area */
  --safe-b: env(safe-area-inset-bottom, 0px);
  --safe-t: env(safe-area-inset-top, 0px);
  --safe-l: env(safe-area-inset-left, 0px);
  --safe-r: env(safe-area-inset-right, 0px);
}
html { -webkit-text-size-adjust: 100%; }
body { overscroll-behavior-y: none; -webkit-tap-highlight-color: transparent; }
a, button, input, select, textarea, summary, label { touch-action: manipulation; }
@media (prefers-reduced-motion: reduce) {
  *, ::before, ::after { animation-duration: .01ms !important; transition-duration: .01ms !important; scroll-behavior: auto !important; }
}
input, select, textarea { font-size: max(16px, 1em); }  /* garde-fou iOS; les classes text-sm sur champs restent corrigées explicitement */
```
Utilitaires Tailwind (dans `tailwind.config.ts` `extend.spacing` ou `@layer utilities`): `pb-safe`, `pt-safe`, `h-nav`, `min-h-tap` = 44 px, `scrollbar-none`. Éviter les valeurs magiques répétées.

Règles transversales:
- Cibles: `min-h-11 min-w-11` (44 px) sur tout élément interactif; espacement entre cibles ≥ 8 px.
- Champs: `text-base` (16 px) minimum, `min-h-11`; `inputMode`, `enterKeyHint`, `autoComplete` renseignés.
- Texte courant: 16 px (`text-base`) pour le contenu lu (résumé, notes, avis); `text-sm` réservé aux métadonnées; `text-xs` interdit pour les actions.
- États pressés: `active:scale-[.98] active:bg-border/40` à la place de `hover:` sur tactile (`@media (hover: hover)` pour les survols; Tailwind: activer `future: { hoverOnlyWhenSupported: true }` dans `tailwind.config.ts`, ce qui limite `hover:` aux pointeurs qui survolent: correctif d'une ligne pour N3).
- Animations: 150-250 ms, `transform`/`opacity` seulement, coupées par `prefers-reduced-motion`.
- Hauteurs: `min-h-dvh`, jamais `100vh`. Pour le clavier: voir `Sheet` (3.4).
- Thèmes: uniquement les variables existantes (`bg-surface`, `border-border`, `text-muted`, `bg-accent`…). Les nouveaux composants ne contiennent aucune couleur en dur; `backdrop-blur` seulement avec `bg-surface/90`.
- Desktop: `md:` conserve la sidebar actuelle; le contenu reste `mx-auto max-w-6xl`; les feuilles deviennent des boîtes centrées `md:max-w-lg`; la barre basse reste `md:hidden`.

### 3.2 Navigation basse (`BottomNav`)

Onglets (5 maximum, 4 aujourd'hui puis 5 quand le social arrive):

| Onglet | Route | Notes |
|---|---|---|
| Découvrir | `/` | recherche + rangées |
| En cours | `/reading` (nouveau, lot 1b) ou ancre `/lists#en-cours` | lectures en cours, progression, note rapide: l'écran le plus utilisé en lecture |
| Mes listes | `/lists` | bibliothèque, objectif |
| Fil | `/social` (futur) | pastille `UnreadBadge` (composant existant, `count` fourni par le serveur) |
| Profil | `/settings` | réglages, Goodreads, thème; plus tard «Profil» |

Choix de départ: 4 onglets Découvrir / En cours / Mes listes / Réglages; l'onglet «Fil» s'insère quand le social est prêt (le composant prend un tableau d'items et un `badge?: number` par item, donc aucun refactor).

Wireframe (390 px, écran iPhone avec barre d'accueil):
```
┌──────────────────────────────────────┐
│▒▒▒▒▒▒▒▒ barre de statut (safe-top) ▒▒▒│
├──────────────────────────────────────┤
│  contenu défilant                     │
│                                       │
├──────────────────────────────────────┤  ← border-t, bg-surface/95 + backdrop-blur
│  ◎         ▤         ☰         ⚙      │  h = 56 px (icônes SVG 24 px)
│Découvrir  En cours  Mes listes  Profil│  libellé 11-12 px, min-w 64 px, cible 56x64
│ ───                                   │  indicateur actif: barre 2 px accent
│▒▒▒▒▒▒▒▒ barre d'accueil (safe-b) ▒▒▒▒▒│
└──────────────────────────────────────┘
```
Structure:
```
<nav aria-label="Navigation principale"
     class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur md:hidden
            pb-[var(--safe-b)] pl-[var(--safe-l)] pr-[var(--safe-r)]">
  <ul class="mx-auto grid max-w-md grid-cols-4">   // grid-cols-5 avec le Fil
    <li><Link aria-current class="relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] active:bg-border/40 ...">
         <svg class="h-6 w-6" .../> <span>Découvrir</span> <UnreadBadge count=… />
```
- Icônes SVG inline (comme le cadenas de `ChapterSquare`), pas de glyphes texte; état actif: trait plein + couleur `text-accent`.
- Réappui sur l'onglet actif: remonte en haut (`scrollTo({top:0, behavior:"smooth"})` sauf reduced-motion), pas de rechargement.
- La pile de navigation par onglet est celle de Next.js (pas de gestion maison); le bouton retour du geste de bord iOS fonctionne par défaut.
- Masquage: la barre est masquée quand une feuille plein écran (note/avis) est ouverte et quand le clavier est visible (détection `visualViewport.height < window.innerHeight * 0.75`), sinon elle remonte au-dessus du clavier sur certains iOS.
- Le contenu: `main` en `pb-[calc(var(--nav-h)+var(--safe-b)+1.5rem)]` sur mobile (remplace `pb-24`), `md:pb-10`.
- Toasts de `SyncManager`: `bottom-[calc(var(--nav-h)+var(--safe-b)+0.75rem)]` au lieu de `bottom-20`, bandeaux du haut avec `pt-[calc(var(--safe-t)+0.5rem)]`.
- Breakpoint: la barre latérale passe à `lg` (1024) pour que l'iPad portrait garde la barre basse (décision à valider; sinon laisser `md`). Safe-area gauche/droite pour l'iPhone en paysage.

### 3.3 En-tête compact (`AppHeader`)

Barre collante en haut de chaque page, 48 px + safe-top:
```
┌──────────────────────────────────────┐
│ ‹  Titre de la page (serif, tronqué)  ⋯ │  retour si page profonde (fiche)
└──────────────────────────────────────┘
```
- Titre `font-serif text-lg truncate`; zone retour 44x44 (`router.back()` avec secours `href`); action droite optionnelle (⋯ ouvre une `Sheet` d'actions: partager, synchro Goodreads…).
- `sticky top-0 z-20 bg-background/90 backdrop-blur pt-[var(--safe-t)]`.
- Sur Découvrir: l'en-tête contient la recherche (champ 44 px, `type="search"`, `enterKeyHint="search"`) et non un `h1`; `LangToggle` passe en puces défilantes sous la recherche, ou dans Réglages (déjà présent là-bas) avec raccourci.
- Desktop (`md:`): l'en-tête est statique, dans le flux, `max-w-6xl`.

### 3.4 Feuille modale (`Sheet`), composant partagé

API: `<Sheet open onClose title snap="auto|half|full" footer={…}>`.

Comportement:
- Mobile: ancrée en bas, `rounded-t-2xl`, poignée de 36x4 px centrée (`h-1 w-9 rounded-full bg-border`), `max-h-[calc(100dvh-var(--safe-t)-1rem)]`, contenu `overflow-y-auto overscroll-contain`, pied collant `pb-[max(var(--safe-b),0.75rem)]`.
- Desktop: boîte centrée `md:max-w-lg md:rounded-2xl`.
- Fond `bg-black/50`; clic sur le fond = fermer (sauf si `dirty`: demande confirmation avec une seconde feuille ou un bandeau «Abandonner ?»).
- Verrouillage du défilement du fond: `document.body.style.overflow = "hidden"` et `position: fixed` à l'ouverture (restauration de `scrollY`), ou `overscroll-behavior: contain` + `inert` sur `main`; à valider sur iOS 17/18.
- Clavier: écouter `window.visualViewport` (`resize`/`scroll`) et exposer `--kb` (hauteur du clavier = `innerHeight - visualViewport.height - offsetTop`); la feuille applique `max-height: calc(100dvh - var(--kb) - …)` et le pied reste au-dessus du clavier (`bottom: var(--kb)`). Sur le focus d'un champ: `scrollIntoView({block:"center"})` après 50 ms. Pas de `autoFocus` automatique à l'ouverture sauf pour les feuilles de saisie dont c'est le but (note, avis), où il est acceptable.
- Fermeture: bouton ✕ 44 px, Échap, geste de glissement vers le bas depuis la poignée/l'en-tête (pointer events, seuil 80 px ou vitesse; `touch-action: none` sur la poignée uniquement; sans bibliothèque), retour arrière du navigateur (pousser une entrée d'historique `#sheet` à l'ouverture et la dépiler à la fermeture: option, risque de conflit avec Next, à tester).
- Accessibilité: `role="dialog" aria-modal aria-labelledby`, piège de focus minimal, retour du focus au déclencheur, texte `prefers-reduced-motion`: pas d'animation.
- Animation: `translate-y-full -> 0` en 200 ms, désactivée par reduced-motion.

Utilisations: aperçu de livre (remplace `BookPanel`), «Ajouter à une liste», statut, progression, note rapide, réponses (social), confirmations de suppression (remplace `confirm()`), sélecteur d'année de l'objectif, menu ⋯.

### 3.5 Couvertures: `CoverRow` et `CoverGrid`, composants partagés

`CoverRow` (rangée horizontale):
```
Titre de la rangée                    Tout voir ›
┌────┐ ┌────┐ ┌────┐ ┌─┐   ← la 4e couverture est coupée volontairement
│    │ │    │ │    │ │ │
└────┘ └────┘ └────┘ └─┘
Titre   Titre   Titre
Auteur  Auteur  Auteur
```
- `-mx-5 flex gap-3 overflow-x-auto px-5 snap-x snap-mandatory scroll-px-5 scrollbar-none`; items `w-[30vw] max-w-36 min-w-[7rem] shrink-0 snap-start` (≈ 3,3 couvertures visibles à 390 px: la 4e dépasse, signal de défilement).
- Zone cliquable = couverture + titre (44 px largement dépassés), état `active:scale-95`.
- Entête avec lien «Tout voir» (44 px de haut) vers une page/feuille en `CoverGrid` quand la rangée contient > 12 éléments.
- `-webkit-overflow-scrolling: touch` n'est plus nécessaire sur iOS récent. `overscroll-behavior-x: contain` pour ne pas déclencher le geste «retour» de Safari en bord d'écran.

`CoverGrid` (listes, résultats):
- `grid grid-cols-3 gap-x-3 gap-y-5` (à 390 px: 3 colonnes de ~108 px; 360 px: ~100 px; `sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6`, comme le `layout="grid"` actuel de `BookBrowser`).
- Option d'affichage «grille / liste» persistée (localStorage ou cookie): la liste = une ligne par livre (miniature 48 px, titre 2 lignes, auteur, mini-barre de progression si en cours), plus dense en texte, pratique pour trier.
- Titre `line-clamp-2 text-[13px]`, auteur `line-clamp-1 text-xs text-muted` (métadonnée seulement).
- Pagination/virtualisation: afficher 36 éléments, puis «Afficher plus» (bouton 44 px) ou `IntersectionObserver`; pas de bibliothèque. Les `loading="lazy"` des images restent.

### 3.6 Écrans

#### A. Découvrir (`/`, `src/app/(app)/page.tsx`, `BookBrowser.tsx`)
```
┌──────────────────────────────────────┐
│ [🔍 Titre, auteur, ISBN…        ]    │ champ 44 px, rounded-full, sticky
│ (Français)(Tous)                      │ puces 36→44 px, défilantes
├──────────────────────────────────────┤
│ En cours ───────────────── Tout voir ›│ ← bande «Reprendre» 1 carte compacte
│ ┌─────────────────────────────────┐   │   couverture 48 px + titre + 42 %
│ │▌ Titre du livre      p. 120/310 │   │   tap = fiche; bouton «+ note» 44 px
│ │▌━━━━━━━━━──────────────  42 %   │   │
│ └─────────────────────────────────┘   │
│ Objectif 2026: 12/24 ━━━━━──────      │   ligne unique (compact) , tap = Mes listes
│                                       │
│ Populaires en France        Tout voir ›│
│ ┌───┐┌───┐┌───┐┌─                      │   CoverRow
│ Nouveautés récentes                   │
│ ┌───┐┌───┐┌───┐┌─                      │
└──────────────────────────────────────┘
```
- La recherche passe en tête, en `sticky`; résultats en `CoverGrid` (3 colonnes) avec pagination «Plus de résultats» à 44 px; état vide et erreur en `text-base`.
- Plusieurs lectures en cours: carrousel horizontal de cartes `w-[85vw]` (snap), au lieu d'une pile verticale; le détail des chapitres (`ChapterGrid`) quitte l'accueil et passe sur l'écran «En cours» et la fiche.
- `RowSkeleton` (`page.tsx:24`): même largeurs que `CoverRow` pour éviter le saut de mise en page.
- Appui sur une couverture: `Sheet` d'aperçu (voir 3.4) avec: couverture 96 px, titre, auteur, notes, résumé 4 lignes + «Lire la suite», actions statut + listes en ligne, bouton principal «Voir la fiche» 48 px; contenu défilant et pied collant. Le calque ne fait plus `max-h-[88dvh]` mais utilise le comportement clavier de `Sheet`.

#### B. En cours (nouvel écran `/reading`, ou section dans `/lists`)
```
┌──────────────────────────────────────┐
│ En cours (3)                          │
├──────────────────────────────────────┤
│ ┌──────┐ Titre du livre (2 lignes)    │
│ │ cou- │ Auteur                       │
│ │ ver- │ ━━━━━━━━━━━━──────── 42 %    │
│ │ ture │ p. 130 / 310   [ − ] [ + ]   │ pas ±1 page, tap sur «p. 130» = saisie
│ └──────┘ [ + Note ] [ Chapitres ▾ ]   │ boutons 44 px, ouvrent des Sheet
│          [ Terminé ✓ ]                 │
└──────────────────────────────────────┘
```
- Une carte par lecture, pleine largeur (pas `lg:grid-cols-2` en mobile), chapitres sous forme de bouton qui ouvre une `Sheet` avec la `ChapterGrid`.
- Progression: composant `ProgressStepper`: boutons −10 / −1 / +1 / +10 pages (44 px), valeur numérique tapable (`inputMode="numeric"`, 16 px), slider conservé (poignée 28 px, piste 8 px, `touch-action: pan-y`), enregistrement différé de 500 ms comme aujourd'hui (logique de `ProgressControl` conservée: seul le rendu change).
- «Terminé ✓» ouvre une `Sheet` de confirmation avec 5 étoiles (≥ 44 px) et lien «Rédiger mon avis» (conversion douce, ne bloque jamais).

#### C. Fiche livre (`/book/[id]`, `book/[id]/page.tsx`)
```
┌──────────────────────────────────────┐
│ ‹   Titre du livre (tronqué)      ⋯  │ AppHeader sticky
├──────────────────────────────────────┤
│  ┌─────────┐   Titre complet (serif,  │
│  │         │   text-2xl, break-words) │
│  │couver-  │   Auteur · 2019          │
│  │ture 128 │   ★ 4,2 Goodreads (12k)  │ 1 note principale + «+3 sources» (Sheet)
│  │   px    │   Genres (défilement →)  │
│  └─────────┘                          │
│ [ À lire ][ En cours ][ Lu ]          │ segmenté pleine largeur, 48 px
│ [ + Listes (2) ]  [ ⋯ ]               │
│ ──────────────────────────────────── │
│ ▸ Résumé            (aperçu 4 lignes) │ sections repliables, repli mémorisé
│ ▸ Chapitres  (12/40)                  │
│ ▸ Mes notes (7)                       │
│ ▸ Mon avis                            │
│                                       │
├──────────────────────────────────────┤
│ ▓ Barre collante (en lecture seule):  │ ← Dock collant, au-dessus de la barre basse
│   42 %  p.130  [ − ][ + ] [+ Note]    │
└──────────────────────────────────────┘
```
Classes/structure clés:
- Hero: `flex gap-4` (couverture `w-28 sm:w-36 shrink-0` à gauche, texte à droite `min-w-0`) au lieu de la couverture seule `w-48` au-dessus; le `grid md:grid-cols-[240px_1fr]` reste pour `md:` (inchangé). Titre `text-2xl md:text-4xl break-words text-balance`; auteur et année sur une ligne. Gain: statut visible dès ~330 px (au lieu de ~500 px).
- Statut: segmenté `grid grid-cols-3 w-full`, `min-h-12`, bouton actif `bg-accent`; «Commencer» devient «En cours» dès sélectionné (libellé fixe «En cours» + sous-texte pour garder la largeur).
- Actions: «Listes» ouvre une `Sheet` (cases à cocher en lignes de 52 px avec interrupteur, champ «Nouvelle liste» 16 px avec bouton «Créer» dans la feuille, `enterKeyHint="done"`). «⋯»: menu (copier l'avis, ouvrir sur Goodreads, supprimer des listes).
- Dock collant (visible seulement si `status === "reading"`): `sticky bottom-[calc(var(--nav-h)+var(--safe-b))] z-20 bg-surface/95 backdrop-blur border-t`, contient `%`, `p.`, pas ±1, bouton «+ Note» (ouvre `Sheet` de note). Disparaît quand le clavier est ouvert.
- Sections: `CollapsibleSection` conservée (min-h 44 px déjà OK), mais défaut repliées sauf «Résumé» (court, 4 lignes + `ExpandableText`) et «Chapitres» si en cours; le libellé «Masquer ▴ / Afficher ▾» devient un chevron seul (gain de largeur), nombre d'éléments dans le titre; `scroll-mt` tient compte de l'en-tête collant (`scroll-mt-[calc(var(--safe-t)+4rem)]`). Mémoriser l'état par section dans `sessionStorage` (conserve la préférence «ne pas gâcher la lecture»).
- Notes: liste en cartes pleine largeur; actions Modifier/Supprimer dans un menu «⋯» 44 px (`Sheet` d'actions) au lieu de deux liens `text-xs`; suppression via confirmation dans une `Sheet`.
- Note rapide plein écran: bouton «+ Note» ouvre `Sheet snap="full"`: textarea `text-base`, grand (min 40 % de l'écran), ligne secondaire: Page (stepper numérique), Chapitre (sélecteur en puces défilantes), Citation (interrupteur 44 px), bouton «Enregistrer» en pied collant au-dessus du clavier. Hors ligne: message «Enregistrée sur l'appareil» (comportement actuel de `saveNote`).
- Avis plein écran: «Écrire mon avis» ouvre une `Sheet snap="full"` (ou page `/book/[id]/review`): étoiles 44x44 (`gap-1`, `text-4xl`, demi-étoiles hors périmètre), textarea `text-base leading-relaxed`, pied: «Enregistrer» + «Insérer mes N notes» en bouton secondaire; copier vers Goodreads dans le menu ⋯. Le brouillon localStorage de `ReviewEditor` est conservé tel quel (clés inchangées).
- Chapitres: `ChapterList` conserve `grid-cols-[repeat(auto-fill,44px)]` mais passe à `justify-between`/`gap-2.5`, avec défilement automatique vers le chapitre en cours et panneau de chapitre dans une `Sheet` (au lieu du bloc inséré `mt-3` dans la grille, qui pousse les chapitres suivants).
- Genres: défilement horizontal sur une ligne (`flex overflow-x-auto whitespace-nowrap scrollbar-none -mx-5 px-5`), «+ N» supprimé en mobile.
- Ratings: première note affichée, les autres dans une `Sheet` «Notes des sites» (ou défilement horizontal).

#### D. Mes listes (`/lists`, `lists/page.tsx`, `ListsManager.tsx`, `ReadingCard.tsx`)
```
┌──────────────────────────────────────┐
│ Mes listes                  [ ⟳ Sync ]│ bouton 44 px, état en dessous (text-sm)
│ ( En cours 3 )( À lire 42 )( Lus 210 )│ onglets segmentés défilants, collants
│ ( Vacances 8 )( + Nouvelle liste )    │
├──────────────────────────────────────┤
│ ▓ Objectif 2026   12 / 24  ━━━━──  50%│ carte compacte, tap = détail (Sheet)
│ [ Grille ▦ | Liste ☰ ]  [ Trier: Récent ▾ ] │
│ ┌───┐┌───┐┌───┐                        │
│ │   ││   ││   │  CoverGrid 3 colonnes  │
│ └───┘└───┘└───┘                        │
│ Titre Titre Titre                     │
│ …                                     │
└──────────────────────────────────────┘
```
- Au lieu d'une seule page avec 3+ rangées horizontales, un seul contenu à la fois sélectionné par une barre d'onglets défilante (`role="tablist"`, chaque onglet 44 px, état `aria-selected`, mémorisé dans l'URL `?liste=lus` pour la compatibilité avec `#lus` de `ReadingGoalCard.tsx:171`). Le contenu est un `CoverGrid` (ou liste), avec compteur.
- Barre de recherche locale dans les listes (filtre côté client, 16 px) et tri (récent, titre, auteur, note): logique pure dans `src/lib/listView.ts` testable.
- Création de liste: chip «+ Nouvelle liste» ouvre une `Sheet` (champ 16 px, bouton «Créer»); suppression et renommage via menu ⋯ par liste (`Sheet`), remplace `DeleteListButton` (`text-xs`) et `confirm()`.
- Bloc synchro: `SyncGoodreadsButton` en bouton 44 px à droite du titre, messages d'état sous le titre en `text-sm` pleine largeur (suppression de `max-w-xs text-right text-xs`).
- Objectif: `ReadingGoalCard` en mode compact par défaut sur cet écran (une ligne + barre), détail et formulaire dans une `Sheet`; année précédente/suivante en boutons 44 px dans la feuille.
- Tirer pour actualiser: option (appel à `router.refresh()` + `SyncManager`), implémentable avec pointer events sur le haut de page; reste facultatif car iOS standalone n'a pas de pull-to-refresh natif.
- Appui long sur une couverture: menu d'actions rapides (statut, ajouter à une liste, retirer) via `Sheet` (gestes simples: `pointerdown` + minuterie 450 ms, annulée au défilement; `contextmenu` ignoré); toujours doublé d'un bouton visible (le geste n'est jamais le seul chemin).

#### E. Réglages / Profil (`/settings`)
```
┌──────────────────────────────────────┐
│ Profil                                │
│ ┌──────────────────────────────────┐ │
│ │ Apparence                      › │ │ lignes de 56 px type «Réglages iOS»,
│ │ Langue des livres        Français ›│ │ chaque ligne ouvre une Sheet ou une
│ │ Goodreads            Connecté    ›│ │ sous-page; état à droite
│ │ Objectifs de lecture           › │ │
│ │ Import / export CSV            › │ │
│ └──────────────────────────────────┘ │
│ [ Se déconnecter ]                    │ bouton plein 48 px, danger
└──────────────────────────────────────┘
```
- Liste groupée `rounded-xl border bg-surface divide-y`, lignes `min-h-14 px-4`, valeur courante à droite en `text-muted`.
- `ThemePicker` en `Sheet` (ou sous-page `/settings/apparence`): pastilles de thème `grid-cols-2`, accent `h-11 w-11`; aperçu en direct (les variables CSS s'appliquent déjà).
- Goodreads: sous-page `/settings/goodreads` (statut, dernière synchro, bouton «Synchroniser» 48 px, «Reconnecter» si `session-expired`); les étapes techniques (jeton, favori, session) dans des `details` dont le `summary` fait 44 px; boutons de `GoodreadsConnect` passés à `min-h-11 px-4 text-base`. Le champ identifiant 16 px; cases à cocher stylées en interrupteurs 44 px.
- CSV: `input type=file` masqué derrière un bouton 44 px «Choisir un fichier».
- Cette refonte est la dernière: la page ne change pas de contenu, seulement de présentation.

#### F. Connexion / inscription (`AuthForm.tsx`)
- Garder `min-h-dvh justify-center`, mais passer à `justify-start pt-[20vh]` quand le clavier est ouvert (`visualViewport`) pour que le bouton reste visible; `autoCapitalize="none" autoCorrect="off" inputMode="email" enterKeyHint="next"`; bouton «afficher le mot de passe» 44 px; bouton principal `min-h-12 text-base`; marges `pb-[var(--safe-b)]`. Champs déjà à 16 px: conserver.

### 3.7 Hors ligne et PWA

- `public/sw.js`: ajouter `/` et `/settings` aux pages en réseau-d'abord/cache (même règle de purge à `/login`), et une page de secours HTML `offline` stylée (retour vers Mes listes) à la place du texte brut 503. Incrémenter `PAGES = "betterread-pages-v2"`.
- Indicateur hors ligne: une pastille discrète dans `AppHeader` (point + «Hors ligne») plutôt qu'un bandeau plein largeur; le bandeau reste pour les écritures en attente avec `pt-[var(--safe-t)]` (cf. C2). Les écritures (notes, avis, progression) passent déjà par `offlineClient`/`offlineQueue`: les `Sheet` doivent afficher «Enregistré sur l'appareil» (état `queued`) sans bloquer.
- Cache des couvertures: le service worker ne les met pas en cache (origine externe `url.origin !== self.location.origin`); sans réseau, les listes affichent le titre à la place (comportement de `BookCover`, correct). Option: `Cache` stale-while-revalidate sur un proxy `/api/cover` si les droits d'images le permettent (hors périmètre mobile v1).
- Mode standalone: détecter `navigator.standalone` / `display-mode: standalone` pour: masquer les liens externes ambigus, ajouter un bouton «Retour» dans l'en-tête (pas de barre Safari), afficher le tutoriel «Ajouter à l'écran d'accueil» dans Réglages quand ce n'est PAS standalone.
- Liens externes (Goodreads): `target="_blank"` ouvre Safari en dehors de la PWA: acceptable, signaler par une icône ↗.

### 3.8 Trois familles d'appareils (complément)

Breakpoints Tailwind (à déclarer dans `tailwind.config.ts`, `screens`): `sm` 640, `md` 768, `lg` 1024, `xl` 1280, plus des alias sémantiques utilisés dans les composants de navigation:

| Famille | Largeur | Appareils | Navigation | Contenu |
|---|---|---|---|---|
| Téléphone | < 768 (`<md`) | iPhone portrait et paysage | Barre basse 4-5 onglets + en-tête compact | Une colonne, feuilles ancrées en bas |
| Tablette | 768 à 1279 (`md` à `<xl`) | iPad portrait (744-834) et paysage (1024-1194) | Rail latéral replié (icône + libellé, 80 px) ; en paysage large `lg`, rail déployé (libellés, 220 px) | Deux colonnes: liste/maître à gauche, détail à droite; grilles 4-6 colonnes; feuilles centrées `max-w-lg` ou panneau latéral |
| Bureau | >= 1280 (`xl`) | PC, grand écran | Sidebar déployée 224 px (actuelle, enrichie) | Trois zones possibles: sidebar, contenu `max-w-6xl`, colonne contextuelle (Fil, minuteur) en `2xl` |

Règles:
- Décision par largeur ET par capacité: `@media (pointer: coarse)` pour les cibles 44 px (conservées sur iPad même en `lg`) et `@media (hover: hover)` pour les survols. Un iPad avec clavier garde des cibles tactiles; un PC garde des cibles 44 px dans les feuilles mais peut densifier les listes (`pointer: fine`: lignes 40 px autorisées hors boutons).
- Navigation: un seul composant `AppNav` rend les trois variantes (barre basse `<md`, rail `md` à `<xl`, sidebar `xl`) à partir de la même liste d'items (même ordre, mêmes badges, mêmes `aria-current`). Remplace la bascule actuelle unique `md:` de `Nav.tsx`/`(app)/layout.tsx` (`md:pl-56`). Le décalage du contenu devient `md:pl-20 xl:pl-56`. L'iPad portrait n'a plus la barre basse (le rail évite de perdre de la hauteur en paysage, où la barre basse mange 56 px sur 700).
- Safe-area: rail et sidebar tiennent compte de `--safe-l` (iPad/iPhone paysage); le contenu reste `pr-[var(--safe-r)]`.
- Contenu: conteneur `mx-auto w-full max-w-3xl` pour les écrans de lecture (fiche, avis, réglages) sur tablette portrait; `max-w-6xl` pour grilles; jamais de lignes > 75 caractères pour le texte lu (`max-w-prose`).
- Feuilles (`Sheet`): téléphone = ancrée en bas; tablette = boîte centrée `max-w-lg` (ou panneau latéral droit `w-96` pour l'aperçu de livre et le minuteur); bureau = idem. Même composant, variantes via classes.
- Écrans maître-détail: sur tablette et bureau, Mes listes affiche à gauche les listes (`w-64`) et à droite la grille; la fiche livre en `lg` passe en deux colonnes (hero + actions collantes à gauche `w-[320px] sticky top-4`, sections à droite). Sur téléphone, pile classique.
- Grilles: `CoverGrid` `grid-cols-3` (téléphone), `md:grid-cols-4`, `lg:grid-cols-5`, `xl:grid-cols-6`, `2xl:grid-cols-8`; `CoverRow` montre 3,3 (téléphone), 5,5 (tablette), 7 (bureau) couvertures via `w-[clamp(7rem,14vw,10rem)]`.
- Orientation: ne pas figer le manifeste en `portrait` (le lot 0 remplace `orientation: "portrait"` par `"any"`: iPad en paysage avec clavier physique). Sur iPhone paysage, bandeau compact (en-tête 40 px), rail masqué au profit de la barre basse réduite à 44 px.
- Clavier physique et souris: raccourcis (`/` focus recherche, `n` nouvelle note, `Échap` ferme la feuille, `j/k` navigation de liste) en lot 5, jamais requis; focus visible (`focus-visible:ring-2 ring-accent`) sur tout ce qui est interactif; états `hover:` activés seulement avec `hover: hover` (option Tailwind déjà proposée).
- Stage Manager / Split View iPad: les largeurs varient en continu; ne jamais se baser sur `screen.width`, seulement sur les media queries et conteneurs (`@container` Tailwind-compatible via classes arbitraires si besoin). Tester 320 px à 1366 px.

#### Navigation à venir (écrans futurs à prévoir dès le lot 1)

Liste d'items cible, avec priorité d'affichage selon la place:

| Item | Route | Téléphone | Tablette | Bureau |
|---|---|---|---|---|
| Accueil / Découvrir | `/` | onglet 1 | rail | sidebar |
| En cours + bouton «Je lis» | `/reading` | onglet 2 (central) | rail | sidebar |
| Mes listes | `/lists` | onglet 3 | rail | sidebar |
| Fil d'actu (badge non lus) | `/feed` | onglet 4 | rail | sidebar + colonne `2xl` |
| Profil (niveau, badges, réglages) | `/profile` (englobe `/settings`) | onglet 5 | rail | sidebar |
| Stats / Défis | `/stats` | dans Profil (carte + lien) ou ligne «Plus» | rail | sidebar |
| Classement | `/ranking` | sous-onglet de Stats/Défis | rail (sous-item) | sidebar (sous-item) |

Principe: 5 onglets maximum sur téléphone. Stats/Défis et Classement n'ont pas d'onglet propre sur téléphone: ils vivent comme sous-vues segmentées dans «Profil» (`Segmented`: Profil | Stats | Défis | Classement) et en entrées directes du rail et de la sidebar sur tablette et bureau (la place existe). `AppNav` reçoit `items: {href, label, icon, badge?, section?: "primary" | "secondary", phone: boolean}`: l'item `phone: false` n'apparaît pas dans la barre basse mais reste dans rail et sidebar; si plus de 5 items `phone: true`, le 5e devient «Plus» (feuille avec les autres).

Wireframes de navigation:
```
Téléphone (390)                 Tablette portrait (820)           Bureau (1440)
┌───────────────┐               ┌──┬────────────────────┐         ┌────────┬──────────────┬─────────┐
│ contenu       │               │◎ │ contenu            │         │BetterR │ contenu      │ colonne │
│               │               │▤ │ (max-w-3xl)        │         │◎ Découv│ (max-w-6xl)  │ contex- │
│               │               │☰ │                    │         │▤ Cours │              │ tuelle: │
│               │               │✉ │                    │         │☰ Listes│              │ minuteur│
│               │               │★ │                    │         │✉ Fil   │              │ Fil     │
│  ◎ ▤ ☰ ✉ ★   │               │📊│                    │         │📊 Stats│              │ (2xl)   │
└───────────────┘               └──┴────────────────────┘         └────────┴──────────────┴─────────┘
  barre basse                     rail 80 px (icône+libellé)         sidebar 224 px
```

#### Minuteur «Je lis» (accessible en un geste)

- Bouton d'action flottant `ReadFab` (48-56 px) ancré au-dessus de la barre basse, centre-droite (`bottom-[calc(var(--nav-h)+var(--safe-b)+0.75rem)] right-4`), visible sur Accueil, En cours et fiche livre; en tablette/bureau, bouton «Je lis» dans l'en-tête (haut droit) et dans le rail. Un seul appui lance le minuteur sur le dernier livre en cours (ou ouvre un sélecteur à 1 appui si plusieurs).
- Pendant la lecture: pastille persistante `ReadingTimerPill` («📖 Titre · 12:34») collée au-dessus de la barre basse sur toutes les pages (téléphone) ou en haut du rail (tablette/bureau); appui = `Sheet` du minuteur (pause, reprise, terminer, page atteinte, note rapide).
- Fin de session: `Sheet` «Où en êtes-vous ?» avec `ProgressStepper` (page de départ préremplie), durée, bouton «Enregistrer» 48 px; enregistrement hors ligne via la file existante.
- Robustesse iOS: l'état du minuteur est un horodatage de départ stocké en localStorage (pas un `setInterval` cumulatif) pour survivre à la mise en veille et à la PWA suspendue; pas de Wake Lock obligatoire (option `navigator.wakeLock` pour garder l'écran allumé, avec repli si indisponible). Logique pure `readingSession.ts` testable (durée à partir d'horodatages, pauses, arrondis, reprise après redémarrage).
- Accessibilité: `role="timer"`, annonces non verbeuses (pas d'`aria-live` à chaque seconde), contrôles 44 px.

#### Autres écrans à venir (principes d'ergonomie)

- Profil avec niveau et badges: en-tête avec avatar, niveau et barre d'expérience; badges en `CoverGrid`-like (grille 3/4/6 colonnes), détail en `Sheet`; aucune animation obligatoire (`prefers-reduced-motion`).
- Stats / Défis: cartes empilées (téléphone) ou grille 2 colonnes (tablette) / 3 (bureau); graphiques en SVG simples avec valeurs lisibles en texte (pas seulement couleur); défis en cartes avec progression et action unique.
- Classement: liste de lignes 56 px, la ligne de l'utilisateur épinglée en bas (téléphone) via `sticky bottom`.
- Fil d'actu: colonne de cartes, réponses en `Sheet` (téléphone) ou panneau latéral (tablette/bureau), pastille de non-lus sur l'item de navigation via `UnreadBadge` (`count` fourni par le layout serveur).

Impact sur les lots (ajouts):
- Lot 0: `orientation: "any"`, déclaration des `screens`, variables `--rail-w`/`--side-w`.
- Lot 1: `AppNav` à trois variantes (barre basse, rail, sidebar) au lieu de la seule barre basse; liste d'items complète déclarée, items futurs masqués tant que les routes n'existent pas (`enabled` selon fonctionnalité); `Sheet` avec variantes centrée et panneau latéral; `ReadFab` et `ReadingTimerPill` ajoutés au lot 1b si le chantier minuteur démarre, sinon emplacement réservé dans le layout.
- Lot 2 et 3: variantes `lg` maître-détail (fiche en 2 colonnes avec colonne gauche collante; listes avec volet gauche); critères de validation iPad ci-dessous.
- Lot 4: rangées adaptatives, hero d'accueil plus large en tablette (reprise de lecture + objectif côte à côte).
- Nouveau lot 6 (après le social): Stats/Défis, Classement, Profil, Fil, minuteur: écrans conçus avec les mêmes composants (`Sheet`, `Segmented`, `CoverGrid`, `AppNav`), un breakpoint par famille.
- Tests Vitest supplémentaires: `navItems` (sélection des items par famille, `phone: false`, repli «Plus», activation selon fonctionnalités), `readingSession` (durées, pauses, reprise).
- Validation manuelle iPad: portrait 744/820/834 et paysage 1024/1194; rail visible et actif, contenu non masqué par le rail, Split View à 1/3 et 1/2 (bascule en barre basse sous 768 sans rechargement), rotation sans perte d'état de formulaire, clavier physique (Tab, focus visible, Échap), souris/trackpad (survols), Stage Manager redimensionné. PC: 1280 / 1440 / 1920 / 2560, zoom navigateur 200 %, navigation au clavier uniquement.

---

## 4. Composants partagés à créer en premier (ordre de dépendance)

Ces briques évitent les conflits avec les chantiers en cours (listes thématiques, Découvrir FR, social): chacun les consommera au lieu de recréer des pastilles/modales.

| Composant | Fichier proposé | Rôle | Notes |
|---|---|---|---|
| Variables safe-area, utilitaires, `hoverOnlyWhenSupported` | `src/app/globals.css`, `tailwind.config.ts` | Socle (3.1) | Aucun impact visuel desktop. |
| `useVisualViewport` | `src/components/useVisualViewport.ts` | Hauteur du clavier (`--kb`), détection clavier ouvert | Logique pure extraite: `keyboardInset(innerHeight, vv)` testable en Vitest. |
| `Sheet` | `src/components/Sheet.tsx` | Feuille (3.4) | Remplace `BookPanel` shell, `confirm()`. |
| `BottomNav` (refonte de `Nav.tsx`) | `src/components/Nav.tsx` | Barre basse (3.2) | Accepte `items` avec `badge`. |
| `AppHeader` | `src/components/AppHeader.tsx` | En-tête compact (3.3) | Titre, retour, action. |
| `Cover`, `CoverRow`, `CoverGrid` | `src/components/CoverRow.tsx`, `CoverGrid.tsx` | Rangées et grilles (3.5) | `CoverSection` actuel de `BookBrowser.tsx` s'appuie dessus. |
| `Segmented`, `Tabs` | `src/components/Segmented.tsx` | Statut, filtre de liste, thème | `role="radiogroup"`/`tablist`, 44 px. |
| `ProgressStepper` | `src/components/ProgressStepper.tsx` | Progression ±1/±10 | Réutilise la logique de `ProgressControl`. |
| `SheetMenu` | dans `Sheet.tsx` | Menu d'actions (⋯) | Items 52 px, destructif en `text-danger`. |

Logique pure testable (Vitest, `src/lib/`): `keyboardInset`, `listView` (filtre/tri par titre, auteur, date d'ajout, note; mémorisation de vue), `progress` (clamp page/pourcentage, pas ±1/±10 sans dépasser `pageCount`: facteur commun avec `ProgressControl`), `swipeDismiss` (décision de fermeture selon distance/vitesse), `navItems` (actif selon `pathname`, ancre «En cours»). Les composants s'appuient sur ces fonctions pour rester sans test de rendu (le dépôt ne teste pas le DOM aujourd'hui, ex. `ChapterSquare.test.ts` teste des fonctions pures).

---

## 5. Découpage en lots (ordonnés par valeur)

### Lot 0 — Socle PWA et correctifs rapides (petit, sans refonte, à faire d'abord)
- Fichiers: `src/app/layout.tsx` (viewport `cover`, icône apple, `statusBarStyle`), `src/app/manifest.ts` (`id`, `scope`, `orientation`, `lang`, `background_color`), `src/app/icons/[size]/route.tsx` (taille 180), `src/app/globals.css`, `tailwind.config.ts`, `src/components/SyncManager.tsx` (safe-top des bandeaux, bas des toasts), `public/sw.js` (pages et page hors ligne).
- Correctifs de saisie sans changer la mise en page: tous les champs `text-sm` en `text-base min-h-11` (C3): `BookActions.tsx`, `ProgressControl.tsx`, `NoteComposer.tsx`, `NotesPanel.tsx`, `ReviewEditor.tsx`, `ListsManager.tsx`, `GoodreadsConnect.tsx`; cibles des petits boutons à `min-h-11` (statut, Terminé, Modifier/Supprimer, LangToggle, liens d'année).
- Valeur: supprime le zoom iOS, rend les actions tapables, aucune dépendance sur les autres chantiers (changements de classes localisés).
- Test: aucun Vitest nécessaire (`theme.test` de synchro des palettes inchangé); contrôle manuel (section 7).

### Lot 1 — Navigation basse + cadre (valeur maximale)
- Composants: `Nav.tsx` (refonte `BottomNav`, SVG, indicateur, badge, double tap = haut), `AppHeader.tsx`, `Sheet.tsx`, `useVisualViewport.ts`; `(app)/layout.tsx` (padding bas calculé, `AppHeader` slot).
- Optionnel: route `/reading` ou ancre; onglet «Fil» branché sur `UnreadBadge` seulement quand le social existe.
- Tests Vitest: `navItems` (état actif), `keyboardInset`.
- Les autres lots consomment ces composants: à livrer et à fusionner avant le reste.

### Lot 2 — Fiche livre
- Fichiers: `src/app/(app)/book/[id]/page.tsx`, `BookActions.tsx` (statut segmenté + feuille des listes), `CollapsibleSection.tsx`, `GenreTags.tsx`, `Ratings.tsx`, `NoteComposer.tsx` + `NotesPanel.tsx` (feuille de saisie plein écran, menu ⋯), `ReviewEditor.tsx` (plein écran), `ChapterList.tsx` + `ChapterPanel.tsx` (panneau en `Sheet`), nouveau `ProgressStepper.tsx` et dock collant.
- Conserver: clés de brouillon `br:draft:review:*`, logique `offlineClient`/`offlineQueue`, `useLibrary`, `useChapters`.
- Test Vitest: `progress` (pas ±1/±10, bornes).

### Lot 3 — Mes listes
- Fichiers: `lists/page.tsx`, `ListsManager.tsx`, `ReadingCard.tsx`, `SyncGoodreadsButton.tsx`, `ReadingGoalCard.tsx`, nouveaux `CoverGrid.tsx`, `Segmented.tsx`, `src/lib/listView.ts`.
- Test Vitest: `listView` (filtre, tri, stabilité).

### Lot 4 — Accueil / Découvrir
- Fichiers: `(app)/page.tsx`, `BookBrowser.tsx` (Sheet d'aperçu + `CoverRow`), `CurrentReadings.tsx`, `CurrentReadingCard.tsx`, `LangToggle.tsx`.
- Dépend des lots 1 (Sheet, header) et du `CoverRow` du lot 3.

### Lot 5 — Réglages, connexion, finitions
- Fichiers: `settings/page.tsx`, `ThemePicker.tsx`, `GoodreadsConnect.tsx`, `GoodreadsTransfer.tsx`, `SyncState.tsx`, `AuthForm.tsx`, nouvelle page hors ligne.
- Terminer par: `prefers-reduced-motion`, geste de glissement pour fermer, appui long, pull-to-refresh (facultatifs).

Estimation indicative: lot 0 petit, lots 1 et 2 moyens, lots 3 à 5 moyens. Chaque lot est livrable seul et laisse l'appli cohérente.

---

## 6. Ordre qui limite les conflits avec les chantiers en cours

Les chantiers parallèles (listes thématiques, Découvrir FR, social) touchent `(app)/page.tsx`, `book/[id]/page.tsx`, `lists/page.tsx`, `Nav.tsx`.
1. Lot 0 d'abord: ne modifie que des classes et fichiers de socle; aucun conflit fonctionnel (rebase trivial).
2. Lot 1 ensuite, en ne touchant `(app)/layout.tsx` et `Nav.tsx` que pour la structure; annoncer l'API de `BottomNav` (items + badge) aux chantiers social et listes avant de l'écrire. Créer `Sheet` et `CoverRow/CoverGrid` dans des fichiers neufs: conflit nul.
3. Les chantiers fonctionnels livrent leurs écrans avec les composants partagés (ou des classes simples) puis les lots 2 à 4 les adaptent: éviter de refondre une page tant qu'un chantier la modifie (lists thématiques: attendre avant le lot 3; Découvrir FR: avant le lot 4; fiche: les lots chapitres/notes/avis sont récents (commit 4bb9329) et stables; le social ajoutera des réponses: utiliser `Sheet` dès le départ).
4. Séparer les commits: (a) création de composants + test, (b) adoption page par page. Les chantiers parallèles peuvent alors adopter `Sheet`/`CoverGrid` sans toucher au reste.
5. Fichiers à fort risque de conflit: `book/[id]/page.tsx`, `lists/page.tsx`, `(app)/page.tsx`, `BookBrowser.tsx`, `Nav.tsx`. Pour la fiche, déplacer la mise en page dans un composant `BookHero` nouveau limite la surface du diff dans `page.tsx`.

---

## 7. Validation manuelle sur iPhone (PWA installée et Safari)

Pour chaque lot, vérifier sur un iPhone avec encoche (ou simulateur Safari 390x844 / 430x932 / 375x667 (SE, sans encoche)) en thèmes clair, sombre, couleur et «auto»:
- Ajout à l'écran d'accueil: icône correcte (pas de capture), lancement plein écran, pas de flash blanc en thème sombre.
- Haut et bas: rien sous l'heure/l'encoche, barre basse au-dessus de la barre d'accueil, dernier élément de page entièrement visible au-dessus de la barre.
- Aucun zoom automatique au focus d'un champ (recherche, note, page, avis, liste, Goodreads, connexion).
- Toutes les cibles tapables mesurent au moins 44x44 pt (inspecter avec Safari Web Inspector: `Responsive Design Mode`; une cible mesurée à < 44 est un échec) et ne se touchent pas.
- Clavier: dans chaque feuille et formulaire, le champ actif et le bouton d'envoi restent visibles; fermer le clavier restaure la mise en page; la barre basse ne remonte pas au-dessus du clavier.
- Feuilles: ouverture/fermeture fluides, glissement vers le bas, fond qui ne défile pas, Échap (clavier externe), VoiceOver lit le titre; retour de focus.
- Rangées horizontales: défilement fluide, la dernière couverture se cale (snap), geste «retour» de bord d'écran non déclenché par erreur.
- Hors ligne (mode avion): ouvrir Mes listes et une fiche déjà visitée; saisir une note et un avis; message «enregistré sur l'appareil»; retour du réseau: envoi (bandeau de `SyncManager`).
- Titres très longs (>80 caractères), auteurs multiples, couverture manquante: pas de débordement horizontal (aucun défilement horizontal de la page entière).
- Rotation paysage (iPhone): pas de contenu sous l'encoche; barre basse utilisable; pas de déformation.
- Taille de texte: Réglages iOS > Taille du texte «plus grande»: pas de coupure des boutons de la barre basse.
- `prefers-reduced-motion` activé (Réglages > Accessibilité > Animations réduites): plus d'animation de feuille.
- Desktop (≥ 1024): même contenu centré, sidebar inchangée, feuilles centrées, aucune régression.
- Performance: Lighthouse/Web Inspector, pas de décalage de mise en page (CLS) sur les rangées et la fiche.

Critères d'acceptation globaux: aucune cible < 44 px, aucun champ < 16 px, aucune zone fixe sous l'encoche ou la barre d'accueil, aucune page à défilement horizontal parasite, et les 3 gestes fréquents (changer de statut, mettre à jour la progression, ajouter une note) en 2 appuis au plus depuis la fiche.

---

## 8. Risques

- R1 `viewport-fit=cover` + `black-translucent`: tout élément `fixed` oublié passera sous l'encoche; faire un tour de `fixed|sticky` (seuls `Nav`, `SyncManager`, `BookPanel`, et le textarea de `ChapterRecap` sont concernés aujourd'hui).
- R2 Clavier iOS: `visualViewport` est suffisant sur iOS 16+, mais le comportement de `position: fixed` avec clavier varie (feuille qui saute); prévoir un repli: feuille plein écran en flux normal (`position: absolute; inset: 0`) pour les saisies longues.
- R3 Verrouillage du défilement du fond sur iOS (rebond): `overflow:hidden` seul est insuffisant sur Safari; utiliser `position: fixed` + restauration du scroll, tester avec la navigation Next.js (risque de perdre la position de scroll au retour).
- R4 Historique et feuilles: pousser des entrées d'historique peut entrer en conflit avec le routeur Next; livrer d'abord sans (le geste de retour ferme alors la page, pas la feuille), ajouter ensuite si l'usage le justifie.
- R5 `statusBarStyle`: le mode `black-translucent` impose de gérer le fond du haut sur chaque thème (variables déjà disponibles: `--background`); à défaut garder `default` et ne traiter que le bas (compromis acceptable pour le lot 1).
- R6 Service worker: ajouter `/` en cache de pages personnelles (liste de lectures) impose la purge à la déconnexion (déjà en place via `/login`) et une version de cache incrémentée; risque de pages périmées affichées hors ligne: étiqueter «Contenu enregistré le …».
- R7 Charge de rendu: grilles de centaines de couvertures; mitigations: pagination locale, `loading="lazy"`, `decoding="async"`, éviter les `backdrop-blur` sur de grandes surfaces (coût GPU).
- R8 Conflits de merge avec les chantiers listes thématiques / Découvrir FR / social (section 6).
- R9 Tests: absence de tests de rendu; la validation reste manuelle (section 7). Envisager plus tard un test Playwright à 390x844 (non installé aujourd'hui, à ne pas ajouter sans accord).
- R10 Accessibilité: gestes (glisser, appui long) toujours doublés d'un contrôle visible; focus gérable; contrastes déjà pilotés par les variables de thème (vérifier `bg-surface/95` + `backdrop-blur` en thème «color»).
- R11 Dépendances: aucune bibliothèque ajoutée (gestes en pointer events natifs).
