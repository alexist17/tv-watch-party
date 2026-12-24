// Les filtres de l'onglet Découvrir. Les mêmes clés existent dans la fonction
// serveur "catalog", qui les traduit pour TMDB.

export type DiscoverType = 'all' | 'movie' | 'tv' | 'anime' | 'documentary';
export type DiscoverSort = 'popular' | 'new' | 'top' | 'upcoming';
export type Genre = keyof typeof GENRE_LABELS;
export type Language = keyof typeof LANGUAGE_LABELS;
export type Period = keyof typeof PERIOD_LABELS;
export type MinRating = '5' | '6' | '7' | '8' | '9';
export type DiscoverFilters = {
  type: DiscoverType;
  sort: DiscoverSort;
  genre: Genre | null;
  period: Period | null;
  minRating: MinRating | null; // note TMDB, pas celle de nos membres
  language: Language | null;
};

export const NO_FILTERS: DiscoverFilters = {
  type: 'all', sort: 'popular', genre: null, period: null, minRating: null, language: null,
};

// Les rangées de Découvrir. D'autres viendront plus tard (par genre, par thème).
export const ROW_TYPES = ['movie', 'tv', 'anime', 'documentary'] as const;
export type RowType = (typeof ROW_TYPES)[number];

const TYPE_LABELS: Record<DiscoverType, string> = {
  all: 'Tout',
  movie: 'Films',
  tv: 'Séries',
  anime: 'Animés',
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

const LANGUAGE_LABELS = {
  fr: 'Français',
  en: 'Anglais',
  es: 'Espagnol',
  it: 'Italien',
  de: 'Allemand',
  pt: 'Portugais',
  ja: 'Japonais',
  ko: 'Coréen',
  zh: 'Chinois',
  hi: 'Hindi',
  tr: 'Turc',
  ar: 'Arabe',
};

// Le serveur traduit ces clés en dates : l'app n'envoie jamais de date.
const PERIOD_LABELS = {
  this_year: 'Cette année',
  since_2020: '2020 à aujourd’hui',
  '2010s': '2010–2019',
  '2000s': '2000–2009',
  '1990s': '1990–1999',
  '1980s': '1980–1989',
  before_1980: 'Avant 1980',
};

// TMDB n'a pas ces genres pour les séries.
const FILM_ONLY: Genre[] = ['thriller', 'horror', 'romance'];

export type Choice<T> = { value: T; label: string };

function toChoices<T extends string>(labels: Record<T, string>): Choice<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

export const TYPE_CHOICES = toChoices(TYPE_LABELS);
export const SORT_CHOICES = toChoices(SORT_LABELS);
export const LANGUAGE_CHOICES = toChoices(LANGUAGE_LABELS);
export const PERIOD_CHOICES = toChoices(PERIOD_LABELS);
export const RATING_CHOICES: Choice<MinRating>[] = (['5', '6', '7', '8', '9'] as const)
  .map((value) => ({ value, label: `${value} et plus` }));
export const ROW_HEADINGS: Record<RowType, string> = TYPE_LABELS;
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

// Le nombre de filtres actifs, affiché sur le bouton « Filtres ».
export function countFilters(filters: DiscoverFilters) {
  return (Object.keys(NO_FILTERS) as (keyof DiscoverFilters)[])
    .filter((key) => filters[key] !== NO_FILTERS[key]).length;
}

export function hasFilters(filters: DiscoverFilters) {
  return countFilters(filters) > 0;
}

// Le titre au-dessus de la grille, par exemple "Mieux notés · Séries · Drame · 2010–2019".
// Le tri n'est pas écrit pour une recherche : il ne s'y applique pas.
export function describeFilters({ type, sort, genre, period, minRating, language }: DiscoverFilters, searching: boolean) {
  return [
    !searching && SORT_LABELS[sort], type !== 'all' && TYPE_LABELS[type], genre && GENRE_LABELS[genre],
    period && PERIOD_LABELS[period], minRating && `${minRating}/10 et plus`, language && LANGUAGE_LABELS[language],
  ].filter(Boolean).join(' · ');
}
