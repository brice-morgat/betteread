// Données de démonstration pour `npm run ui:shots`. À n'exécuter que sur la base temporaire
// (DATABASE_URL fourni par ui-shots.mjs). Affiche sur la sortie standard un JSON {email,password,ids}.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.DATABASE_URL ?? "";
if (!url.includes("shots.db")) {
  console.error("Refus: DATABASE_URL doit pointer vers la base temporaire shots.db.");
  process.exit(1);
}

const db = new PrismaClient();
const EMAIL = "demo@betteread.test";
const PASSWORD = "demo-password-123";
const day = (iso) => new Date(`${iso}T12:00:00Z`);

const PALETTE = ["#b4532a", "#2563eb", "#15803d", "#7c3aed", "#be185d", "#0f766e", "#a16207", "#475569"];
function cover(title, i) {
  const bg = PALETTE[i % PALETTE.length];
  const words = title.split(" ").slice(0, 4);
  const lines = words.map((w, k) => `<text x="100" y="${130 + k * 32}" font-family="Georgia,serif" font-size="24" fill="#fff" text-anchor="middle">${w.replace(/&/g, "&amp;")}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${bg}"/><rect x="12" y="12" width="176" height="276" fill="none" stroke="#fff" stroke-opacity=".5"/>${lines.join("")}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const BOOKS = [
  { title: "Le Nom de la rose", authors: ["Umberto Eco"], pages: 600, year: 1980, status: "read", finished: "2026-02-14", rating: 5 },
  { title: "Les Piliers de la Terre", authors: ["Ken Follett"], pages: 1050, year: 1989, status: "read", finished: "2026-04-02" },
  { title: "Outlander: Le Chardon et le Tartan", authors: ["Diana Gabaldon"], pages: 800, year: 1991, status: "read", finished: "2026-06-20" },
  { title: "Orgueil et Préjugés", authors: ["Jane Austen"], pages: 380, year: 1813, status: "read", finished: "2026-08-09" },
  { title: "Le Seigneur des anneaux: La Communauté de l'anneau", authors: ["J. R. R. Tolkien"], pages: 560, year: 1954, status: "reading", page: 210, chapters: 12 },
  { title: "Dune", authors: ["Frank Herbert"], pages: 700, year: 1965, status: "reading", page: 90 },
  { title: "Le Petit Prince", authors: ["Antoine de Saint-Exupéry"], pages: 96, year: 1943, status: "to-read" },
  { title: "L'Étranger", authors: ["Albert Camus"], pages: 185, year: 1942, status: "to-read" },
  { title: "Jonathan Strange et Mr Norrell", authors: ["Susanna Clarke"], pages: 1000, year: 2004, status: "to-read" },
  { title: "La Passe-miroir", authors: ["Christelle Dabos"], pages: 480, year: 2013, status: "to-read" },
  { title: "Les Orgueils et les Amours d'une très longue série médiévale en plusieurs volumes", authors: ["Auteur Au Nom Très Très Long"], pages: 420, year: 2019, status: "to-read" },
  { title: "Rebecca", authors: ["Daphné du Maurier"], pages: 450, year: 1938, status: "read", finished: "2026-10-30" },
];

const CHAPTER_TITLES = [
  "Un voyage attendu depuis longtemps", "Le passé qui revient", "Trois, c'est une compagnie", "Un raccourci vers les champignons",
  "Une conspiration démasquée", "Le vieux Forêt", "Dans la maison de Tom Bombadil", "Brouillard sur les coteaux des Hauts-des-Tertres",
  "À l'enseigne du Poney fringant", "Grands-Pas", "Un couteau dans le noir", "Fuite vers le gué",
];

async function main() {
  const user = await db.user.create({
    data: { email: EMAIL, name: "Démo", passwordHash: await bcrypt.hash(PASSWORD, 10) },
  });
  const shelf = {};
  for (const [kind, name] of [["to-read", "À lire"], ["reading", "En cours"], ["read", "Lus"]]) {
    shelf[kind] = await db.shelf.create({ data: { userId: user.id, name, kind } });
  }
  const medieval = await db.shelf.create({ data: { userId: user.id, name: "Médiéval", kind: "custom", description: "Châteaux, moines et sombres complots." } });
  const romance = await db.shelf.create({ data: { userId: user.id, name: "Romance", kind: "custom" } });

  const ids = {};
  for (const [i, b] of BOOKS.entries()) {
    const book = await db.book.create({
      data: {
        title: b.title,
        authors: JSON.stringify(b.authors),
        isbn13: `97800000${String(i).padStart(5, "0")}`,
        coverUrl: i === 10 ? null : cover(b.title, i),
        description: "Un roman de démonstration pour contrôler la mise en page: assez de texte pour passer à la ligne plusieurs fois et voir comment le résumé se replie sur un petit écran. ".repeat(3),
        pageCount: b.pages,
        publishedYear: b.year,
      },
    });
    ids[b.title] = book.id;
    await db.shelfItem.create({ data: { shelfId: shelf[b.status].id, bookId: book.id } });
    if (b.status === "read") {
      await db.readingProgress.create({
        data: { userId: user.id, bookId: book.id, currentPage: b.pages, percent: 100, startedAt: day("2026-01-05"), finishedAt: day(b.finished) },
      });
    } else if (b.status === "reading") {
      await db.readingProgress.create({
        data: { userId: user.id, bookId: book.id, currentPage: b.page, percent: Math.round((b.page / b.pages) * 100), startedAt: day("2026-11-20") },
      });
    }
  }
  const link = (shelfId, title) => db.shelfItem.create({ data: { shelfId, bookId: ids[title] } });
  await link(medieval.id, "Le Nom de la rose");
  await link(medieval.id, "Les Piliers de la Terre");
  await link(medieval.id, "Outlander: Le Chardon et le Tartan");
  await link(romance.id, "Orgueil et Préjugés");
  await link(romance.id, "Rebecca");

  const chBook = ids["Le Seigneur des anneaux: La Communauté de l'anneau"];
  await db.bookChapters.create({ data: { userId: user.id, bookId: chBook, total: 12, titles: JSON.stringify(CHAPTER_TITLES) } });
  for (const c of [1, 2, 3, 4, 5]) await db.chapterRead.create({ data: { userId: user.id, bookId: chBook, chapter: c, readAt: day("2026-11-2" + c % 10) } });
  await db.readingNote.create({ data: { userId: user.id, bookId: chBook, chapter: 3, content: "Les hobbits se cachent des cavaliers noirs: ambiance pesante.", page: 70 } });
  await db.readingNote.create({ data: { userId: user.id, bookId: chBook, chapter: 5, content: "« Le monde est changé. »", isQuote: true, page: 110 } });
  await db.readingNote.create({ data: { userId: user.id, bookId: chBook, chapter: null, content: "Penser à relire la carte au début.", page: 8 } });

  const readBook = ids["Le Nom de la rose"];
  await db.review.create({
    data: { userId: user.id, bookId: readBook, rating: 4.5, content: "Une enquête médiévale érudite et haletante. Les digressions théologiques demandent un peu d'effort, mais la bibliothèque labyrinthe vaut le voyage." },
  });
  await db.readingNote.create({ data: { userId: user.id, bookId: readBook, content: "« Stat rosa pristina nomine, nomina nuda tenemus. »", isQuote: true, page: 599 } });
  await db.readingGoal.create({ data: { userId: user.id, year: 2026, target: 20 } });

  const [chapterEdition, readEdition] = await Promise.all([chBook, readBook].map((id) =>
    db.book.findUniqueOrThrow({ where: { id }, select: { isbn13: true } }),
  ));
  console.log(JSON.stringify({
    email: EMAIL,
    password: PASSWORD,
    ids: { chapters: `isbn_${chapterEdition.isbn13}`, read: `isbn_${readEdition.isbn13}` },
  }));
}

main().finally(() => db.$disconnect());
