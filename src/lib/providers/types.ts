export type ProviderId = "openlibrary" | "googlebooks" | "hardcover" | "goodreads";

/** Livre tel que renvoyé par UN fournisseur, sans fusion. */
export interface ProviderBook {
  provider: ProviderId;
  externalId: string;
  title: string;
  authors: string[];
  isbn13?: string;
  coverUrl?: string;
  description?: string;
  pageCount?: number;
  publishedYear?: number;
  rating?: number; // sur 5
  ratingsCount?: number;
  genres?: string[];
  /** Code de langue de l'édition (ex. fr), quand le fournisseur le donne. */
  language?: string;
}

export interface SearchOpts {
  lang?: "fr";
  /** Durée de cache serveur en secondes. */
  revalidate?: number;
  /** Nombre de résultats à sauter (pagination). */
  offset?: number;
}

/** Chaque source implémente cette interface et ignore les autres. */
export interface BookProvider {
  id: ProviderId;
  search(query: string, limit?: number, opts?: SearchOpts): Promise<ProviderBook[]>;
  getBook(externalId: string): Promise<ProviderBook | null>;
  findByIsbn?(isbn13: string): Promise<ProviderBook | null>;
}

export interface SourceRating {
  rating: number;
  count?: number;
}

/** Livre fusionné: chaque fournisseur garde ses données dans `sources`. */
export interface MergedBook {
  id: string; // isbn_<13> | ol_<id> | gb_<id>
  title: string;
  authors: string[];
  isbn13?: string;
  coverUrl?: string;
  description?: string;
  pageCount?: number;
  publishedYear?: number;
  genres?: string[];
  ratings: Partial<Record<ProviderId, SourceRating>>;
  sources: Partial<Record<ProviderId, ProviderBook>>;
}
