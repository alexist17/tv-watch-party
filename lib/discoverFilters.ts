// Les filtres de l'onglet Découvrir. Les mêmes clés existent dans la fonction
// serveur "catalog", qui les traduit pour TMDB.

export type DiscoverType = 'all' | 'movie' | 'tv' | 'anime' | 'documentary';
export type DiscoverSort = 'popular' | 'new' | 'top' | 'upcoming';
export type Genre = keyof typeof GENRE_LABELS;
export type DiscoverFilters = { type: DiscoverType; sort: DiscoverSort; genre: Genre | null };

export const NO_FILTERS: DiscoverFilters = { type: 'all', sort: 'popular', genre: null };

const TYPE_LABELS: Record<DiscoverType, string> = {
  all: 'Tout',
  movie: 'Films',
  tv: 'Séries',
  anime: 'Animes',
  documentary: 'Documentaires',
};

const SORT_LABELS: Record<DiscoverSort, string> = {
  popular: 'Populaires',
  new: 'Nouveautés',
  top: 'Mieux notés',
  upcoming: 'Bientôt',
};

const GENRE_LABELS = {
  action: 'Action et aventure',
  comedy: 'Comédie',
  drama: 'Drame',
  scifi: 'SF et fantastique',
  crime: 'Policier',
  thriller: 'Thriller',
  horror: 'Horreur',
  romance: 'Romance',
  mystery: 'Mystère',
  animation: 'Animation',
  family: 'Famille',
  history: 'Histoire et guerre',
};

// TMDB n'a pas ces genres pour les séries.
const FILM_ONLY: Genre[] = ['thriller', 'horror', 'romance'];

export type Choice<T> = { value: T; label: string };

function toChoices<T extends string>(labels: Record<T, string>): Choice<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

export const TYPE_CHOICES = toChoices(TYPE_LABELS);
export const SORT_CHOICES = toChoices(SORT_LABELS);
const GENRE_CHOICES = toChoices(GENRE_LABELS);

// Les genres utiles pour ce type : on ne propose pas un choix toujours vide.
export function genresFor(type: DiscoverType) {
  if (type === 'documentary') return [];
  if (type === 'tv') return GENRE_CHOICES.filter(({ value }) => !FILM_ONLY.includes(value));
  if (type === 'anime') return GENRE_CHOICES.filter(({ value }) => !FILM_ONLY.includes(value) && value !== 'animation');
  return GENRE_CHOICES;
}

// Changer de type retire le genre s'il n'existe pas pour ce type.
export function withType(filters: DiscoverFilters, type: DiscoverType): DiscoverFilters {
  const keep = genresFor(type).some(({ value }) => value === filters.genre);
  return { ...filters, type, genre: keep ? filters.genre : null };
}

export function hasFilters({ type, sort, genre }: DiscoverFilters) {
  return type !== 'all' || sort !== 'popular' || genre !== null;
}

// Le titre au-dessus de la liste, par exemple "Nouveautés · Séries · Drame".
export function describeFilters(filters: DiscoverFilters) {
  if (!hasFilters(filters)) return 'Populaires cette semaine';
  const { type, sort, genre } = filters;
  // Dans "Tout", un genre propre aux films ne montre que des films : on le dit.
  const shownType = type === 'all' && genre && FILM_ONLY.includes(genre) ? 'movie' : type;
  return [SORT_LABELS[sort], shownType !== 'all' && TYPE_LABELS[shownType], genre && GENRE_LABELS[genre]]
    .filter(Boolean).join(' · ');
}
