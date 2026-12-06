/**
 * Rapprochement d'un titre vu dans un classement (titre + auteurs, sans ISBN) avec un résultat de catalogue.
 * Volontairement strict: mieux vaut ne pas afficher un livre qu'ouvrir la mauvaise fiche.
 */
export const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const VOLUME = /\b(?:tomes?|volumes?|vol\.|t\.?)\s*0*(\d{1,3})\b|#\s*0*(\d{1,3})\b/i;
// Mentions ajoutées par les boutiques après un tiret: elles ne font pas partie du titre.
const SUFFIX = /^(version|[ée]dition|prix|partie|album|collector|roman$|le final)/i;
const BUNDLE = /coffret|box(ed)? set|books? (collection|set)|int[ée]grale| \/ /i;

export interface ParsedTitle {
  title: string;
  volume?: number;
}

/** Retire numéro de tome, parenthèses et mentions commerciales. */
export function parseTitle(raw: string): ParsedTitle {
  let s = raw.replace(/’/g, "'");
  let volume: number | undefined;
  const m = s.match(VOLUME);
  if (m) {
    volume = Number(m[1] ?? m[2]);
    s = m.index ? s.slice(0, m.index) : s.slice(m[0].length);
  }
  s = s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  const parts = s.split(/\s+[-–—]\s+/);
  const cut = parts.findIndex((p, i) => i > 0 && SUFFIX.test(p.trim()));
  const kept = (cut > 0 ? parts.slice(0, cut) : parts).join(" - ");
  const title = kept.replace(/\s+/g, " ").replace(/^[\s,.:;\-–—]+|[\s,.:;(\-–—]+$/g, "");
  return { title: title || raw.trim(), volume };
}

/** Formes acceptables du titre cherché: complet, ou sans son sous-titre. */
function wantedKeys(title: string): Set<string> {
  const keys = [title, title.split(":")[0]];
  const sentence = title.split(". ")[0];
  if (sentence.length >= 12) keys.push(sentence);
  return new Set(keys.map(norm).filter(Boolean));
}

export function titleMatches(wanted: string, candidate: string): boolean {
  if (BUNDLE.test(candidate) && !BUNDLE.test(wanted)) return false;
  const want = parseTitle(wanted);
  const keys = wantedKeys(want.title);
  const cand = parseTitle(candidate);
  let volume = cand.volume;

  // Le titre du candidat, entier ou l'un de ses segments («Série T.1 : Titre»).
  const segments = [cand.title, ...candidate.replace(/\([^)]*\)/g, " ").split(/:|\s+[-–—]\s+/)];
  const found = segments.map(norm).some((s) => {
    if (keys.has(s)) return true;
    const numbered = s.match(/^(.+) (\d{1,3})$/); // «One Piece 1»
    if (numbered && keys.has(numbered[1])) {
      volume ??= Number(numbered[2]);
      return true;
    }
    return false;
  });
  if (!found) return false;
  // Un tome ne doit pas ouvrir la fiche d'un autre: sans numéro, on suppose le tome 1.
  return (want.volume ?? 1) === (volume ?? 1);
}

export const surname = (author: string) =>
  norm(author)
    .split(" ")
    .filter((w) => w.length > 1)
    .pop() ?? "";

export function authorMatches(wanted: string[], candidate: string[]): boolean {
  const words = new Set(candidate.flatMap((a) => norm(a).split(" ")));
  return wanted.some((a) => words.has(surname(a)));
}
