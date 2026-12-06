/**
 * Sélection éditoriale pour l'accueil en français, affichée sous les classements (providers/charts.ts).
 * Elle reste là quand ceux-ci tombent. Maintenue à la main, chaque titre est résolu via
 * Google Books, ou Open Library en secours (cache 7 jours).
 * À remplacer par une sélection personnalisée quand l'historique de lecture existera.
 */
export interface CuratedRow {
  title: string;
  books: [title: string, author: string][];
}

export const CURATED_ROWS: CuratedRow[] = [
  {
    title: "Incontournables de la littérature française",
    books: [
      ["L'Étranger", "Albert Camus"],
      ["Le Petit Prince", "Antoine de Saint-Exupéry"],
      ["Les Misérables", "Victor Hugo"],
      ["Le Comte de Monte-Cristo", "Alexandre Dumas"],
      ["Madame Bovary", "Gustave Flaubert"],
      ["Voyage au bout de la nuit", "Louis-Ferdinand Céline"],
      ["Bonjour tristesse", "Françoise Sagan"],
      ["Les Fleurs du mal", "Charles Baudelaire"],
      ["Germinal", "Émile Zola"],
      ["Le Rouge et le Noir", "Stendhal"],
    ],
  },
  {
    title: "Romans contemporains",
    books: [
      ["La Horde du Contrevent", "Alain Damasio"],
      ["Chanson douce", "Leïla Slimani"],
      ["L'Anomalie", "Hervé Le Tellier"],
      ["Au revoir là-haut", "Pierre Lemaitre"],
      ["L'Élégance du hérisson", "Muriel Barbery"],
      ["Les Particules élémentaires", "Michel Houellebecq"],
      ["La Carte et le Territoire", "Michel Houellebecq"],
      ["Changer l'eau des fleurs", "Valérie Perrin"],
      ["Ce que le jour doit à la nuit", "Yasmina Khadra"],
    ],
  },
  {
    title: "Polars & thrillers",
    books: [
      ["Les Rivières pourpres", "Jean-Christophe Grangé"],
      ["La Vérité sur l'affaire Harry Quebert", "Joël Dicker"],
      ["Les hommes qui n'aimaient pas les femmes", "Stieg Larsson"],
      ["Le Syndrome E", "Franck Thilliez"],
      ["Gone Girl", "Gillian Flynn"],
      ["Le Silence des agneaux", "Thomas Harris"],
      ["Le Crime de l'Orient-Express", "Agatha Christie"],
      ["Arsène Lupin, gentleman cambrioleur", "Maurice Leblanc"],
      ["Le Chien des Baskerville", "Arthur Conan Doyle"],
      ["Brisé", "Karine Giebel"],
    ],
  },
  {
    title: "Science-fiction & fantasy",
    books: [
      ["Dune", "Frank Herbert"],
      ["Fondation", "Isaac Asimov"],
      ["Le Seigneur des anneaux", "J. R. R. Tolkien"],
      ["Le Trône de fer", "George R. R. Martin"],
      ["Harry Potter à l'école des sorciers", "J. K. Rowling"],
      ["Le Guide du voyageur galactique", "Douglas Adams"],
      ["Les Chroniques martiennes", "Ray Bradbury"],
      ["1984", "George Orwell"],
      ["Le Meilleur des mondes", "Aldous Huxley"],
      ["Le Nom du vent", "Patrick Rothfuss"],
    ],
  },
  {
    title: "BD & mangas",
    books: [
      ["Astérix le Gaulois", "René Goscinny"],
      ["Tintin au Tibet", "Hergé"],
      ["L'Arabe du futur", "Riad Sattouf"],
      ["Persepolis", "Marjane Satrapi"],
      ["Maus", "Art Spiegelman"],
      ["Le Secret de l'Espadon", "Edgar P. Jacobs"],
      ["One Piece", "Eiichiro Oda"],
    ],
  },
];
