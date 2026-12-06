# Spécification: thèmes de couleurs

Statut: à implémenter. Aucun changement de base de données.

## 0. État actuel (constats)

- `tailwind.config.ts`: 7 couleurs `rgb(var(--x) / <alpha-value>)`: background, surface, foreground, muted, border, accent, accent-foreground. Tout le code passe par ces classes.
- `src/app/globals.css`: `:root` = clair; `@media (prefers-color-scheme: dark)` = sombre. Pas de `color-scheme`.
- `src/app/layout.tsx`: `<html lang="fr">` sans attribut de thème; `viewport.themeColor = "#b4532a"` fixe.
- Préférence existante: `setLang` (`src/app/actions.ts`) pose le cookie `br_lang` (1 an, `path=/`, `sameSite=lax`) puis `revalidatePath("/", "layout")`. `getLang()` (`src/lib/lang.ts`) le relit. `LangToggle` = formulaires + boutons `aria-pressed`.
- `src/app/manifest.ts`: `background_color #faf8f5`, `theme_color #b4532a` statiques.
- `public/sw.js`: cache statique `/_next/static/` (cache d'abord) et pages `/lists` + `/book/*` (réseau d'abord). Aucune règle sur le CSS autrement que via `/_next/static/`.
- Seules couleurs Tailwind fixes trouvées: `text-red-600` / `hover:text-red-600` (erreurs et actions destructrices) et `bg-black/50` (voile de modale). Pas de `dark:`, pas de `bg-white`/`text-black`.

## 1. Thèmes et palettes

Valeurs: **Automatique** (défaut, suit le système), **Clair**, **Sombre**, **Coloré**. Identifiants: `auto | light | dark | color`.

Nouvelle variable `--danger` (texte d'erreur), exposée dans Tailwind sous `danger`. Les autres variables sont inchangées.

| Variable | Clair | Sombre | Coloré (accent Violet) |
|---|---|---|---|
| background | 250 248 245 | 15 14 13 | 255 244 214 |
| surface | 255 255 255 | 26 24 22 | 255 252 240 |
| foreground | 28 25 23 | 245 242 238 | 46 16 101 |
| muted | 120 113 108 | 168 162 158 | 101 82 140 |
| border | 231 226 218 | 43 40 37 | 233 196 120 |
| accent | 180 83 42 | 224 122 77 | 109 40 217 |
| accent-foreground | 255 255 255 | 15 14 13 | 255 255 255 |
| danger | 185 28 28 | 248 113 113 | 190 18 60 |

Clair et Sombre reprennent exactement les valeurs actuelles (aucun changement visuel), plus `danger`. « Automatique » = Clair ou Sombre selon `prefers-color-scheme`.

### Contrastes WCAG (calculés, formule de luminance relative WCAG 2.x; seuil 4,5:1)

| Paire | Clair | Sombre | Coloré |
|---|---|---|---|
| foreground / background | 16,50 | 17,28 | 13,90 |
| foreground / surface | 17,49 | 15,86 | 14,83 |
| muted / background | 4,53 | 7,65 | 6,11 |
| muted / surface | 4,80 | 7,02 | 6,51 |
| accent-foreground / accent | 4,99 | 6,48 | 7,10 |
| accent / background (liens `text-accent`) | 4,70 | 6,48 | 6,48 |
| accent / surface | 4,99 | 5,95 | 6,91 |
| danger / background | 6,10 | 6,97 | 5,74 |
| danger / surface | 6,47 | 6,40 | 6,12 |

Note: muted/background en Clair (4,53) est limite mais conforme; ne pas l'éclaircir. L'ancien rouge `red-600` donnait 3,99 sur fond sombre: c'était un défaut, corrigé par `danger`. `border` est décoratif (1,5:1), hors seuil texte.

### Thème Coloré et accent

- Fond crème-jaune chaud, texte indigo profond, accent saturé. Clair par nature (`color-scheme: light`).
- L'accent est au choix parmi 5, **uniquement pour Coloré** (les autres thèmes gardent leur accent fixe). Défaut: `violet`. Cookie `br_accent`.

| Accent | accent | accent-foreground | accent/background | accent/surface | foreground/accent |
|---|---|---|---|---|---|
| violet | 109 40 217 | 255 255 255 | 6,48 | 6,91 | 7,10 (ff/accent) |
| bleu | 3 105 161 | 255 255 255 | 5,41 | 5,77 | 5,93 |
| vert | 4 120 87 | 255 255 255 | 5,00 | 5,34 | 5,48 |
| rose | 190 24 93 | 255 255 255 | 5,51 | 5,88 | 6,04 |
| orange | 194 65 12 | 255 255 255 | 4,73 | 5,04 | 5,18 |

(Dernière colonne = accent-foreground / accent.) Tous ≥ 4,5:1. Seules `--accent` et `--accent-foreground` changent entre accents. `danger` Coloré (190 18 60, rose-rouge) reste distinguable de l'accent rose par l'icône/le texte d'erreur (`role="alert"`); la couleur ne porte pas seule l'information.

## 2. Mécanisme

### Stockage
- Cookies `br_theme` (`auto|light|dark|color`) et `br_accent` (`violet|bleu|vert|rose|orange`), mêmes options que `br_lang` (1 an, `path=/`, `sameSite=lax`). Pas de colonne en base: la préférence est par appareil, comme la langue. Limite assumée: pas de synchro entre appareils (la synchro est possible plus tard via une colonne `User.theme`, hors périmètre).
- Valeur absente ou invalide → `auto` / `violet`.

### Nouveau module `src/lib/theme.ts`
- `THEMES`, `ACCENTS` (tuples `as const`), types `Theme`, `Accent`.
- `parseTheme(v: unknown): Theme`, `parseAccent(v: unknown): Accent` (retour par défaut si invalide).
- `getTheme()`, `getAccent()` (lisent `cookies()`, comme `getLang`).
- `PALETTES: Record<"light"|"dark"|"color", Record<Var, string>>` et `ACCENT_PALETTES: Record<Accent, {accent, accentForeground}>`: source de vérité documentaire et testable (valeurs du §1).
- `THEME_COLOR_HEX: Record<"light"|"dark"|"color", string>`: `#faf8f5`, `#0f0e0d`, `#fff4d6` (= background de chaque thème).

### `src/app/globals.css`
Sélecteurs sur l'attribut seul (pas `:root[...]`) pour que les aperçus des Réglages puissent poser `data-theme` sur un div. Ordre à respecter (même spécificité, le dernier gagne):

1. `:root, [data-theme="light"] { …clair…; color-scheme: light; --danger: 185 28 28; }`
2. `[data-theme="dark"] { …sombre…; color-scheme: dark; }`
3. `[data-theme="color"] { …coloré violet…; color-scheme: light; }`
4. `[data-theme="color"][data-accent="bleu"] { --accent…; --accent-foreground…; }` (idem vert, rose, orange)
5. `@media (prefers-color-scheme: dark) { :root[data-theme="auto"] { …sombre… ; color-scheme: dark; } }` (placé en dernier; spécificité supérieure).

Supprimer l'ancien bloc `@media` nu. Sans attribut (cache hors ligne ancien), `:root` = clair; acceptable. `color-scheme` fait suivre barres de défilement, champs natifs et `<select>`.

### Rendu serveur sans flash
- `src/app/layout.tsx` devient asynchrone: `const [theme, accent] = await Promise.all([getTheme(), getAccent()])` puis `<html lang="fr" data-theme={theme} data-accent={accent}>`. Le HTML sort déjà avec le bon thème; « auto » est résolu par CSS pur (aucun JS, aucun script en tête).
- Le layout racine lit des cookies: il est dynamique. Aucune page n'est statique aujourd'hui (auth partout), donc pas de régression de rendu. Les pages `/login` et `/register` sont aussi thématisées; le cookie survit à la déconnexion (voulu).
- `meta theme-color`: remplacer `export const viewport` par `generateViewport()` asynchrone:
  - `auto` → `themeColor: [{media:"(prefers-color-scheme: light)", color:"#faf8f5"}, {media:"(prefers-color-scheme: dark)", color:"#0f0e0d"}]`
  - autre → `THEME_COLOR_HEX[theme]`.
  - Conserver `width: "device-width"`, `initialScale: 1`. Le `#b4532a` fixe disparaît (la barre d'état prend la couleur de fond du thème).
- `appleWebApp.statusBarStyle` reste `"default"` (pas de variante dynamique possible dans `metadata` simple; voir risques).

## 3. Interface

### Fichiers
- `src/components/ThemePicker.tsx` (nouveau, `"use client"`): choix du thème + choix de l'accent.
- `src/app/actions.ts`: ajouter `setTheme(theme: string)` et `setAccent(accent: string)`.
- `src/app/(app)/settings/page.tsx`: nouvelle section **Apparence** placée avant « Langue des livres ».
- `tailwind.config.ts`: ajouter `danger: c("danger")`.

### Actions serveur (`actions.ts`)
- `setTheme(theme)`: `const v = parseTheme(theme)`; si `theme !== v` → lever une erreur (valeur forgée refusée, pas de cookie écrit); sinon `cookies().set("br_theme", v, {maxAge: 31536000, path:"/", sameSite:"lax"})` puis `revalidatePath("/", "layout")`. Même schéma pour `setAccent` / `br_accent`.
- Pas d'authentification requise (préférence locale, utilisable aussi sur `/login`; le sélecteur n'est exposé que dans Réglages).

### Composant `ThemePicker`
- Props: `theme: Theme`, `accent: Accent`.
- Groupe 1: `role="radiogroup"` `aria-labelledby` (titre « Thème »). Quatre `<label>` en cartes contenant un `<input type="radio" name="theme" class="peer sr-only">` natif (flèches clavier et tabulation gérées nativement). Carte: `peer-checked:border-accent peer-checked:ring-2 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-accent ring-offset-background`. Libellé texte toujours visible (« Automatique », « Clair », « Sombre », « Coloré »), l'état n'est pas porté par la couleur seule (coche ou `peer-checked` + texte « Sélectionné » pour lecteurs d'écran via `sr-only`).
- Aperçu dans chaque carte: mini-maquette de ~64×40 px, `data-theme="light|dark|color"` (+ `data-accent={accent}` pour Coloré) avec `bg-background border border-border`, « Aa » en `text-foreground`, petite pastille `bg-accent`. « Automatique »: deux moitiés (`data-theme="light"` à gauche, `data-theme="dark"` à droite). Les aperçus sont `aria-hidden`.
- `onChange`: appliquer tout de suite `document.documentElement.dataset.theme = v` (retour visuel instantané), puis `startTransition(() => setTheme(v))`. En cas d'erreur de l'action, restaurer la valeur de la prop et afficher un `<p role="alert" class="text-danger">`.
- Groupe 2 (visible seulement si le thème courant est `color`): `role="radiogroup"` « Couleur d'accent », 5 pastilles rondes 32 px (`data-theme="color" data-accent=x`, fond `bg-accent`), `aria-label` = nom (« Violet »…), même mécanique, `onChange` → `dataset.accent` puis `setAccent`.
- Cibles tactiles ≥ 44 px (carte entière cliquable; pastilles avec marge 6 px autour).
- Texte d'aide: « Automatique suit le réglage de votre appareil. »

### Réglages (`settings/page.tsx`)
- Ajouter `getTheme()` et `getAccent()` au `Promise.all` existant; rendre `<section className="mt-8"><h2 className="mb-1 font-medium">Apparence</h2><ThemePicker theme={theme} accent={accent} /></section>`.

## 4. Audit des couleurs codées en dur

Remplacer `text-red-600` par `text-danger` et `hover:text-red-600` par `hover:text-danger` (même rendu en Clair à ±0,1 de contraste, lisible en Sombre/Coloré).

`text-red-600` (message d'erreur):
- `src/components/AuthForm.tsx:85`
- `src/components/BookActions.tsx:111`
- `src/components/GoodreadsConnect.tsx:157`, `:289`
- `src/components/GoodreadsDirect.tsx:38`
- `src/components/GoodreadsTransfer.tsx:126`, `:138`
- `src/components/ListsManager.tsx:36`
- `src/components/NoteComposer.tsx:84`
- `src/components/NotesPanel.tsx:87`
- `src/components/ReadingCard.tsx:45`
- `src/components/ReviewEditor.tsx:187`
- `src/components/SyncGoodreadsButton.tsx:71`
- `src/components/SyncState.tsx:71`, `:91`, `:130`

`hover:text-red-600` (survol destructif):
- `src/components/GoodreadsConnect.tsx:119`, `:231`
- `src/components/GoodreadsDirect.tsx:78`
- `src/components/ListsManager.tsx:54`
- `src/components/NotesPanel.tsx:117`

Les numéros de ligne datent de l'état actuel (certains fichiers sont modifiés non commités: `SyncState.tsx`): rechercher `red-600` plutôt que se fier aux numéros. Après correction: `grep -rn "red-\|#[0-9a-f]\{3,6\}" src` ne doit plus rien renvoyer hors exceptions ci-dessous.

À conserver (sans changement):
- `src/components/BookBrowser.tsx:107` `bg-black/50`: voile de modale, correct dans les 3 thèmes (ne pas utiliser `foreground/50`: clair en Sombre).
- `src/app/icons/[size]/route.tsx` (`#b4532a`, `#fff`): icône PWA statique, indépendante du thème.
- `src/lib/bookmarklet.ts:132` (`#1c1917`): injecté dans la page Goodreads, hors application.
- Étoiles `★` (`Ratings.tsx:17`, `ReviewEditor.tsx:121`): utilisent `text-accent`; à vérifier visuellement (accent orange/jaune sur fond crème du Coloré).
- Tous les `text-accent` (42 occurrences) sont des liens/états sur background ou surface: contrastes ≥ 4,5:1 vérifiés au §1. Aucun `text-accent` sur `bg-accent`.
- `disabled:opacity-60` sur les boutons accent: contraste réduit, état désactivé exempté.

## 5. PWA

- `manifest.ts`: **inchangé** (`theme_color #b4532a`, `background_color #faf8f5`). Le manifeste est récupéré sans cookies: impossible de le personnaliser par utilisateur. La balise `meta theme-color` du §2 prime à l'exécution sur `theme_color` pour la barre de titre. Limite: l'écran de lancement Android (splash) reste crème même en Sombre.
- Icônes: inchangées.
- `public/sw.js`: aucun changement de code ni bump de version de cache.
  - CSS statique `/_next/static/` à nom hashé: les nouvelles règles de thème arrivent avec le nouveau build; le cache d'abord reste correct.
  - Pages `/lists` et `/book/*` en cache contiennent `data-theme` figé au moment de la mise en cache. Si on change de thème en ligne puis qu'on ouvre hors ligne une page non revisitée, elle s'affiche avec l'ancien thème jusqu'à la prochaine visite en ligne. Accepté (cas rare, sans perte de données). Un script inline de correction a été écarté (avertissement d'hydratation, complexité).

## 6. Tests

### Vitest automatisables (`src/lib/theme.test.ts`)
- `parseTheme`: accepte `auto|light|dark|color`; renvoie `auto` pour `undefined`, `""`, `"Dark"`, `"dark "`, `"<script>"`, nombre, `null`. Idem `parseAccent` → `violet`.
- Complétude: pour chaque thème explicite, `PALETTES[t]` contient exactement les 8 variables (background, surface, foreground, muted, border, accent, accent-foreground, danger), chacune au format `^\d{1,3} \d{1,3} \d{1,3}$` avec canaux 0–255. `ACCENT_PALETTES` couvre les 5 accents.
- Contraste (helper `contrast(a,b)` dans le test): pour chaque thème et pour chaque accent du Coloré (palette fusionnée), ≥ 4,5 pour foreground/background, foreground/surface, muted/background, muted/surface, accent-foreground/accent, accent/background, accent/surface, danger/background, danger/surface. Contrôle de garde: `contrast("0 0 0","255 255 255")` ≈ 21.
- `THEME_COLOR_HEX[t]` égal à la conversion hex de `PALETTES[t].background`.
- Synchro CSS ↔ table: lire `src/app/globals.css` (`fs.readFileSync`) et vérifier que chaque valeur de `PALETTES` et `ACCENT_PALETTES` y figure dans le bloc du bon sélecteur (`:root, [data-theme="light"]`, `[data-theme="dark"]`, `[data-theme="color"]`, `…[data-accent="bleu"]`…) et que le bloc `prefers-color-scheme` + `[data-theme="auto"]` reprend la palette sombre. Évite la dérive entre CSS et tests.
- Action `setTheme` (si `cookies`/`revalidatePath` sont mockés avec `vi.mock`): valeur valide → cookie posé avec les bonnes options; valeur invalide → erreur et aucun cookie.
- Garde anti-régression: test qui parcourt `src/**/*.tsx` et échoue si `red-600|bg-white|text-black` apparaît (hors liste d'exceptions du §4).

### Vérifications manuelles
- Pour chaque thème: Découvrir, Mes listes, fiche livre, Réglages, `/login`, modale `BookBrowser`, états d'erreur (provoquer une erreur de formulaire), champs de saisie et `<select>`.
- Rechargement dur et navigation: aucun flash du mauvais thème (throttling CPU + « disable cache »).
- « Automatique »: basculer le thème de l'OS (DevTools: Rendering → emulate `prefers-color-scheme`) sans recharger la page.
- Clavier: Tab entre groupes, flèches dans un groupe, anneau de focus visible dans les 3 thèmes; lecteur d'écran annonce « bouton radio, 2 sur 4 ».
- Mobile installé (PWA): couleur de barre d'état/titre selon thème; ouverture hors ligne d'une page en cache.
- Chaque accent du Coloré: boutons, liens, étoiles, états actifs lisibles.
- Zoom 200 % et texte agrandi: les cartes s'empilent sans débordement.

## 7. Hors périmètre et risques

Hors périmètre:
- Synchro du thème entre appareils (base de données), thèmes personnalisés, choix d'accent pour Clair/Sombre, polices, taille du texte, thème planifié par horaire.
- Thème de l'icône PWA, du splash et du manifeste; thème de l'extension navigateur (`extension/`).

Risques:
- Dérive CSS/table de palettes: couverte par le test de synchro.
- Layout racine dynamique: vérifier qu'aucune route n'était prévue en statique (aucune aujourd'hui).
- `statusBarStyle: "default"` sur iOS PWA: texte de barre d'état noir sur fond Sombre peu lisible; si observé, passer à `black-translucent` ou `default` selon thème via un `<meta>` posé dans le layout.
- Splash Android crème en Sombre (limite du manifeste statique).
- Pages en cache hors ligne avec ancien thème (§5).
- `muted` Clair à 4,53:1: ne pas modifier sans recalcul; tout changement de palette doit repasser le test de contraste.
- Les fichiers `src/components/SyncState.tsx` et autres sont modifiés non commités sur la branche courante: faire les remplacements `red-600` après intégration de ces changements pour éviter les conflits.
