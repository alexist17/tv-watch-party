// =====================================================================
// Fonction serveur "catalog" : le catalogue de films et séries.
// Elle tourne chez Supabase, pas dans le téléphone.
//
// 1. Elle vérifie que la personne est connectée.
// 2. Elle interroge TMDB avec une clé secrète, connue du serveur seulement.
// 3. Elle range les titres, les épisodes et les acteurs dans la base et les renvoie à l'app.
//
// Demandes acceptées (méthode POST) :
//   { "action": "home" }                                    les rangées de Découvrir (gardées 6 heures)
//   { "action": "row", "type": "tv", "page": 2 }            la suite d'une rangée
//   { "action": "for_you" }                                 « Pour toi » : d'après mes titres les mieux notés
//   { "action": "popular", "page": 1 }
//   { "action": "search", "query": "matrix", "page": 1 }    + les filtres ci-dessous, sauf sort
//   { "action": "discover", "sort": "new", "type": "tv", "genre": "drama", "page": 1 }
//       sort       : popular, new, top, upcoming
//       type       : all, movie, tv, anime, documentary
//       genre      : une clé de la liste GENRES, ou null
//       period     : une clé de la liste PERIODS, ou null
//       year       : une année, ou null (ancien filtre : à retirer quand plus aucune app ne l'envoie)
//       min_rating : note TMDB minimale, de 1 à 9, ou null
//       language   : une langue de la liste LANGUAGES, ou null
//   { "action": "seasons", "title_id": "..." }                      liste des saisons
//   { "action": "episodes", "title_id": "...", "season_number": 1 }  épisodes d'une saison
//   { "action": "cast", "title_id": "..." }                         acteurs principaux d'un titre
//   { "action": "person", "person_id": "..." }                      un acteur et sa filmographie
//
// Chaque personne a un nombre limité de demandes, et l'app entière aussi
// (fichier SQL 09g). Si le compteur ne répond pas, la demande est refusée.
//
// Secret à créer dans Supabase : TMDB_READ_TOKEN
// (sur TMDB : "Jeton d'accès en lecture à l'API"). Ne jamais l'écrire ici.
// =====================================================================

import { withSupabase } from 'npm:@supabase/server@1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const TMDB_URL = 'https://api.themoviedb.org/3';
const MAX_PAGE = 50;
const MAX_QUERY_LENGTH = 100;
const MAX_CAST = 15; // acteurs affichés sur la fiche d'un titre
const MAX_FILMOGRAPHY = 100; // les titres les plus connus d'un acteur

// Numéros des genres chez TMDB
const GENRE_ANIMATION = 16;
const GENRE_DOCUMENTARY = 99;
const GENRE_NEWS = 10763;
const GENRE_TALK = 10767;

// Nos genres, traduits en numéros TMDB. Les films et les séries n'ont pas
// les mêmes : une liste vide veut dire que TMDB n'a pas ce genre.
const GENRES = {
  action: { movie: [28, 12], tv: [10759] },
  comedy: { movie: [35], tv: [35] },
  drama: { movie: [18], tv: [18] },
  scifi: { movie: [878, 14], tv: [10765] },
  crime: { movie: [80], tv: [80] },
  thriller: { movie: [53], tv: [] },
  horror: { movie: [27], tv: [] },
  romance: { movie: [10749], tv: [] },
  mystery: { movie: [9648], tv: [9648] },
  animation: { movie: [16], tv: [16] },
  family: { movie: [10751], tv: [10751] },
  history: { movie: [36, 10752], tv: [10768] },
} satisfies Record<string, Record<'movie' | 'tv', number[]>>;

const SORTS = ['popular', 'new', 'top', 'upcoming'] as const;
const TYPES = ['all', 'movie', 'tv', 'anime', 'documentary'] as const;
const ROWS = ['movie', 'tv', 'anime', 'documentary'] as const; // les rangées de Découvrir
const LANGUAGES = ['fr', 'en', 'es', 'it', 'de', 'pt', 'ja', 'ko', 'zh', 'hi', 'tr', 'ar'] as const;
const FIRST_YEAR = 1880;

// Les tranches du filtre « Année » : première et dernière sortie acceptées.
// L'app envoie seulement la clé, jamais de date.
const PERIODS = {
  this_year: () => [`${dayFromNow(0).slice(0, 4)}-01-01`, `${dayFromNow(0).slice(0, 4)}-12-31`],
  since_2020: () => ['2020-01-01', dayFromNow(0)],
  '2010s': () => ['2010-01-01', '2019-12-31'],
  '2000s': () => ['2000-01-01', '2009-12-31'],
  '1990s': () => ['1990-01-01', '1999-12-31'],
  '1980s': () => ['1980-01-01', '1989-12-31'],
  before_1980: () => [`${FIRST_YEAR}-01-01`, '1979-12-31'],
} satisfies Record<string, () => [string, string]>;

const RANKING = 10; // "Populaire cette semaine"
const CACHE_KEY = 'home:1'; // changer le numéro si la forme de la réponse change
const CACHE_HOURS = 6;

// « Pour toi »
const LIKED_FROM = 8; // un titre « aimé » a au moins cette note, sur 10
const LIKED_COUNT = 5; // titres aimés utilisés, les mieux notés d'abord
const FOR_YOU_COUNT = 20; // titres proposés
const FOR_YOU_CACHE_DAYS = 7;
const MAX_RATED_EPISODES = 1000;

const SEARCH_PAGES = 3; // pages TMDB lues d'un coup quand une recherche est filtrée

const NEW_DAYS = 90; // "Nouveautés" : sorties des 3 derniers mois
const UPCOMING_DAYS = 180; // "Bientôt" : sorties des 6 prochains mois
// Nombre de votes minimum pour être "mieux noté" : sans cela, un titre
// avec un seul vote de 10/10 serait premier.
const MIN_VOTES = 200;
const MIN_VOTES_DOCUMENTARY = 50;

type TmdbItem = {
  id: number;
  media_type?: string;
  adult?: boolean;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  original_language?: string;
  origin_country?: string[]; // séries seulement
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  popularity?: number;
  vote_average?: number;
  vote_count?: number;
};

type TmdbPage = { results?: TmdbItem[]; total_pages?: number };

type TmdbSeason = { season_number: number; name?: string; episode_count?: number; air_date?: string | null };

type TmdbEpisode = {
  id: number;
  season_number: number;
  episode_number: number;
  name?: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string | null;
};

type TmdbPerson = { id: number; name?: string; profile_path?: string | null; adult?: boolean; order?: number };

type Filters = {
  type: (typeof TYPES)[number];
  genre: keyof typeof GENRES | null;
  period: keyof typeof PERIODS | null;
  year: number | null;
  minRating: number | null;
  language: (typeof LANGUAGES)[number] | null;
};
type HomeRequest = { action: 'home' };
type RowRequest = { action: 'row'; type: (typeof ROWS)[number]; page: number };
type ForYouRequest = { action: 'for_you' };
type PopularRequest = { action: 'popular'; page: number };
type SearchRequest = Filters & { action: 'search'; query: string; page: number };
type DiscoverRequest = Filters & { action: 'discover'; sort: (typeof SORTS)[number]; page: number };
type SeriesRequest =
  | { action: 'seasons'; titleId: string }
  | { action: 'episodes'; titleId: string; season: number };
type PeopleRequest = { action: 'cast'; titleId: string } | { action: 'person'; personId: string };
type CatalogRequest =
  | HomeRequest | ForYouRequest | RowRequest | PopularRequest | SearchRequest | DiscoverRequest | SeriesRequest | PeopleRequest;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UNAVAILABLE = 'Le catalogue est momentanément indisponible.';

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

// Les filtres : chaque valeur doit être dans une liste ou entre deux bornes.
function readFilters(body: Record<string, unknown>): Filters | null {
  const { type = 'all', genre = null, period = null, year = null, min_rating: minRating = null, language = null } = body;
  if (!TYPES.includes(type as Filters['type'])) return null;
  if (genre !== null && (typeof genre !== 'string' || !Object.hasOwn(GENRES, genre))) return null;
  if (period !== null && (typeof period !== 'string' || !Object.hasOwn(PERIODS, period))) return null;
  if (year !== null && !isIntegerBetween(year, FIRST_YEAR, new Date().getUTCFullYear() + 10)) return null;
  if (minRating !== null && !isIntegerBetween(minRating, 1, 9)) return null;
  if (language !== null && !LANGUAGES.includes(language as (typeof LANGUAGES)[number])) return null;
  return { type, genre, period, year, minRating, language } as Filters;
}

// Contrôle ce que l'app envoie. Renvoie null si la demande est incorrecte.
// Rien d'autre que ces demandes n'est accepté, et aucune adresse n'est lue.
function readRequest(body: unknown): CatalogRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { action, query, page = 1, title_id: titleId, season_number: season, person_id: personId } = body as Record<string, unknown>;

  if (action === 'person') {
    return typeof personId === 'string' && UUID.test(personId) ? { action, personId } : null;
  }
  if (action === 'seasons' || action === 'episodes' || action === 'cast') {
    if (typeof titleId !== 'string' || !UUID.test(titleId)) return null;
    if (action !== 'episodes') return { action, titleId };
    if (!isIntegerBetween(season, 0, 10000)) return null;
    return { action, titleId, season };
  }

  if (action === 'home' || action === 'for_you') return { action };
  if (!isIntegerBetween(page, 1, MAX_PAGE)) return null;
  if (action === 'popular') return { action, page };

  const { type, sort } = body as Record<string, unknown>;
  if (action === 'row') return ROWS.includes(type as RowRequest['type']) ? { action, type, page } as RowRequest : null;

  const filters = readFilters(body as Record<string, unknown>);
  if (!filters) return null;
  if (action === 'discover' && SORTS.includes(sort as DiscoverRequest['sort'])) {
    return { ...filters, action, sort: sort as DiscoverRequest['sort'], page };
  }
  if (action === 'search' && typeof query === 'string') {
    const text = query.trim();
    if (text.length >= 1 && text.length <= MAX_QUERY_LENGTH) return { ...filters, action, query: text, page };
  }
  return null;
}

// Les chemins sont toujours écrits par ce fichier. Les seules parties variables
// sont des numéros lus dans notre base ou contrôlés par readRequest.
async function askTmdb<T>(path: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(TMDB_URL + path);
  url.searchParams.set('language', 'fr-FR');
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000), // on abandonne après 8 secondes
  });
  if (!response.ok) throw new Error(`TMDB a répondu ${response.status}`);
  return (await response.json()) as T;
}

// TMDB n'a pas de catégorie "anime" : on s'en approche avec l'animation du Japon.
// Pour un film, TMDB ne donne que la langue dans ses listes, pas le pays.
function mediaTypeOf(item: TmdbItem) {
  const genres = item.genre_ids ?? [];
  if (genres.includes(GENRE_DOCUMENTARY)) return 'documentary';
  const isJapanese = item.original_language === 'ja' || item.origin_country?.includes('JP');
  if (genres.includes(GENRE_ANIMATION) && isJapanese) return 'anime';
  return item.media_type as 'movie' | 'tv';
}

// Transforme un résultat TMDB en ligne de notre table "titles".
function toRow(item: TmdbItem) {
  return {
    provider: 'tmdb',
    // Chez TMDB, un film et une série peuvent porter le même numéro :
    // on garde donc le type devant, par exemple "movie:603".
    external_id: `${item.media_type}:${item.id}`,
    media_type: mediaTypeOf(item),
    title: item.title || item.name || '',
    original_title: item.original_title || item.original_name || null,
    overview: item.overview || null,
    poster_path: item.poster_path || null,
    release_date: item.release_date || item.first_air_date || null,
    genre_ids: item.genre_ids ?? null, // pour le futur badge « Explorateur »
    updated_at: new Date().toISOString(),
  };
}

// Quand TMDB ne précise pas si c'est un film ou une série, on l'ajoute.
function withKind(found: TmdbPage, kind: 'movie' | 'tv'): TmdbPage {
  return { ...found, results: (found.results ?? []).map((item) => ({ ...item, media_type: kind })) };
}

// ---------- Les limites ----------
// Le nombre d'appels à TMDB pour cette demande, au maximum.
function tmdbCalls(request: CatalogRequest) {
  if (request.action === 'home') return 7;
  if (request.action === 'for_you') return LIKED_COUNT;
  if (request.action === 'search') return isFiltered(request) ? SEARCH_PAGES : 1;
  if (request.action === 'row') return request.type === 'movie' || request.type === 'tv' ? 1 : 2;
  if (request.action === 'discover') return listQuestions(request).length;
  return 1;
}

type Answer = 'ok' | 'user' | 'app' | 'broken';

// À appeler avant TMDB. L'identité vient de la connexion vérifiée, jamais de ce
// que l'app envoie. "user" = cette personne va trop vite, "app" = plafond de
// toute l'app, "broken" = le compteur ne répond pas (refusé aussi).
async function askLimit(
  request: CatalogRequest, userId: string, db: SupabaseClient, calls = tmdbCalls(request),
): Promise<Answer> {
  const isSearch = request.action === 'search';
  const { data, error } = await db.rpc('catalog_allow', {
    p_user: userId,
    p_kind: isSearch ? 'search' : request.action === 'for_you' ? 'for_you' : 'browse',
    p_cost: isSearch ? calls : 1, // une recherche filtrée compte pour 3
    p_calls: calls,
  });
  if (data === 'ok' || data === 'user' || data === 'app') return data;
  console.error('Compteur en panne :', error?.code ?? data);
  return 'broken';
}

function refuse(answer: Exclude<Answer, 'ok'>) {
  if (answer === 'user') return fail(429, 'Tu vas un peu vite. Réessaie dans un instant.');
  if (answer === 'app') return fail(429, 'Il y a beaucoup de monde en ce moment. Réessaie dans un instant.');
  return fail(503, UNAVAILABLE);
}

// ---------- Tendances de la semaine ----------
async function trending(kind: 'all' | 'movie' | 'tv', page: number, token: string) {
  const found = await askTmdb<TmdbPage>(`/trending/${kind}/week`, token, { page: String(page) });
  return kind === 'all' ? found : withKind(found, kind);
}

// ---------- Recherche ----------
// TMDB ne sait pas filtrer une recherche, sauf par année pour les films ou les
// séries. On filtre donc nous-mêmes les résultats reçus.
function isFiltered({ type, genre, period, year, minRating, language }: Filters) {
  return type !== 'all' || Boolean(genre || period || year || minRating || language);
}

function matches(item: TmdbItem, { type, genre, period, year, minRating, language }: Filters) {
  const kind = item.media_type;
  if (kind !== 'movie' && kind !== 'tv') return false;
  if (type === 'movie' || type === 'tv') {
    if (kind !== type) return false;
  } else if (type !== 'all' && mediaTypeOf(item) !== type) return false;
  if (genre) {
    const ids: readonly number[] = GENRES[genre][kind];
    if (!item.genre_ids?.some((id) => ids.includes(id))) return false;
  }
  const date = item.release_date || item.first_air_date || '';
  if (year && !date.startsWith(String(year))) return false;
  if (period) {
    const [from, to] = PERIODS[period]();
    if (date < from || date > to) return false; // un titre sans date est refusé
  }
  if (minRating && (item.vote_average ?? 0) < minRating) return false;
  return !language || item.original_language === language;
}

async function searchTitles(request: SearchRequest, token: string): Promise<TmdbPage> {
  const { type, year, query, page } = request;
  const kind = type === 'movie' || type === 'tv' ? type : null;
  const ask = async (tmdbPage: number) => {
    const params: Record<string, string> = { page: String(tmdbPage), query, include_adult: 'false' };
    if (!kind) return await askTmdb<TmdbPage>('/search/multi', token, params);
    if (year) params[kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = String(year);
    return withKind(await askTmdb<TmdbPage>(`/search/${kind}`, token, params), kind);
  };
  if (!isFiltered(request)) return await ask(page);

  // Le filtre enlève beaucoup de résultats : on lit plusieurs pages d'un coup.
  const first = await ask((page - 1) * SEARCH_PAGES + 1);
  const total = first.total_pages ?? 1;
  const others = Array.from({ length: SEARCH_PAGES - 1 }, (_, i) => (page - 1) * SEARCH_PAGES + 2 + i)
    .filter((tmdbPage) => tmdbPage <= total);
  const pages = [first, ...await Promise.all(others.map(ask))];
  return {
    total_pages: Math.ceil(total / SEARCH_PAGES),
    results: pages.flatMap((found) => found.results ?? []).filter((item) => matches(item, request)),
  };
}

// ---------- Découvrir avec des filtres ----------
// La date du jour, plus ou moins quelques jours, au format 2026-12-24.
function dayFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

// Les dates demandées par le tri et par la tranche d'années, réunies : la plus
// tardie des premières dates, la plus proche des dernières. null = pas de limite.
function datesOf({ sort, period }: DiscoverRequest): [string, string] | null {
  const wanted: [string, string][] = [];
  if (sort === 'new') wanted.push([dayFromNow(-NEW_DAYS), dayFromNow(0)]);
  if (sort === 'upcoming') wanted.push([dayFromNow(1), dayFromNow(UPCOMING_DAYS)]);
  if (period) wanted.push(PERIODS[period]());
  if (wanted.length === 0) return null;
  // Écrites comme 2026-12-24, les dates se rangent dans l'ordre alphabétique.
  return [wanted.map(([from]) => from).sort().at(-1)!, wanted.map(([, to]) => to).sort()[0]];
}

// Les questions à poser à TMDB : il sépare les films et les séries.
function listQuestions(request: DiscoverRequest) {
  const { type, genre } = request;
  const dates = datesOf(request);
  if (dates && dates[0] > dates[1]) return []; // par exemple « Bientôt » et « Avant 1980 »
  // Un anime = animation + pays d'origine Japon : c'est une approximation.
  const required = type === 'anime' ? GENRE_ANIMATION : type === 'documentary' ? GENRE_DOCUMENTARY : null;
  const kinds = type === 'movie' || type === 'tv' ? [type] : (['movie', 'tv'] as const);
  return kinds.flatMap((kind) => {
    const ids: number[] | null = genre && GENRES[genre][kind];
    // Dans "with_genres", "|" veut dire "ou" et "," veut dire "et". On ne peut
    // pas mélanger les deux : s'il faut les deux, on pose une question par genre.
    const filters = !ids ? [required ? String(required) : '']
      : ids.length === 0 ? []
      : required ? ids.map((id) => `${required},${id}`)
      : [ids.join('|')];
    return filters.map((withGenres) => ({ kind, withGenres }));
  });
}

async function discoverTitles(request: DiscoverRequest, token: string): Promise<TmdbPage> {
  const { sort, type, year, minRating, language, page } = request;
  const dates = datesOf(request);
  const pages = await Promise.all(listQuestions(request).map(async ({ kind, withGenres }) => {
    const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const params: Record<string, string> = {
      page: String(page),
      include_adult: 'false',
      sort_by: sort === 'top' ? 'vote_average.desc' : 'popularity.desc',
    };
    if (withGenres) params.with_genres = withGenres;
    if (type === 'anime') params.with_origin_country = 'JP';
    if (language) params.with_original_language = language;
    if (year) params[kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = String(year);
    if (minRating) params['vote_average.gte'] = String(minRating);
    if (sort === 'top' || minRating) {
      params['vote_count.gte'] = String(sort === 'top' && type !== 'documentary' ? MIN_VOTES : MIN_VOTES_DOCUMENTARY);
    }
    if (dates) [params[`${date}.gte`], params[`${date}.lte`]] = dates;
    return withKind(await askTmdb<TmdbPage>(`/discover/${kind}`, token, params), kind);
  }));

  const score = (item: TmdbItem) => (sort === 'top' ? item.vote_average : item.popularity) ?? 0;
  return {
    total_pages: Math.max(1, ...pages.map((found) => found.total_pages ?? 1)),
    results: pages
      .flatMap((found) => found.results ?? [])
      // Les journaux et les talk-shows quotidiens rempliraient la liste.
      .filter((item) => !item.genre_ids?.some((id) => id === GENRE_NEWS || id === GENRE_TALK))
      .sort((a, b) => score(b) - score(a)),
  };
}

// ---------- Les rangées de Découvrir ----------
// Films et séries : les tendances TMDB. Animes et documentaires : TMDB n'a pas
// de tendances pour eux, on prend les plus populaires de ces genres.
function rowTitles(type: RowRequest['type'], page: number, token: string): Promise<TmdbPage> {
  if (type === 'movie' || type === 'tv') return trending(type, page, token);
  return discoverTitles(
    { action: 'discover', sort: 'popular', type, genre: null, period: null, year: null, minRating: null, language: null, page }, token);
}

async function buildHome(token: string, db: SupabaseClient) {
  const [popular, ...rows] = await Promise.all([
    trending('all', 1, token),
    ...ROWS.map((type) => rowTitles(type, 1, token)),
  ]);
  // Un seul enregistrement pour toutes les rangées : un titre peut être dans plusieurs.
  const saved = await storeTitles([popular, ...rows].flatMap((found) => found.results ?? []), db);
  const byId = new Map(saved.map((title) => [title.external_id, title]));
  const pick = (found: TmdbPage) => [...new Set((found.results ?? []).map((item) => `${item.media_type}:${item.id}`))]
    .flatMap((id) => byId.get(id) ?? []);
  return {
    popular: pick(popular).slice(0, RANKING),
    rows: ROWS.map((type, i) => ({ type, titles: pick(rows[i]), total_pages: Math.min(rows[i].total_pages ?? 1, MAX_PAGE) })),
  };
}

// Les rangées sont les mêmes pour tout le monde : on les garde 6 heures (fichier
// SQL 09f), et elles ne comptent pas dans les limites. Si TMDB est en panne ou si
// la limite est atteinte, on renvoie la dernière version connue.
async function home(request: HomeRequest, userId: string, token: string, db: SupabaseClient) {
  const { data: cached, error } = await db
    .from('catalog_cache').select('payload, updated_at').eq('key', CACHE_KEY).maybeSingle();
  if (error) console.error('Cache illisible :', error.code);
  if (cached && Date.now() - Date.parse(cached.updated_at) < CACHE_HOURS * 3_600_000) return Response.json(cached.payload);

  const answer = await askLimit(request, userId, db);
  if (answer !== 'ok') return cached ? Response.json(cached.payload) : refuse(answer);

  try {
    const payload = await buildHome(token, db);
    const saved = await db
      .from('catalog_cache').upsert({ key: CACHE_KEY, payload, updated_at: new Date().toISOString() });
    if (saved.error) console.error('Cache non enregistré :', saved.error.code);
    return Response.json(payload);
  } catch (failure) {
    if (!cached) throw failure;
    console.error('Rangées anciennes renvoyées :', failure instanceof Error ? failure.message : failure);
    return Response.json(cached.payload);
  }
}

// ---------- « Pour toi » ----------
type Liked = { external_id: string; title: string; rating: number; date: string };
type LikedTitle = { external_id: string; title: string };
type StoredTitle = Awaited<ReturnType<typeof storeTitles>>[number];

// Mes titres les mieux notés. "mine" a seulement les droits de la personne
// connectée : la base refuse les notes privées des autres. Le filtre user_id
// reste nécessaire, car certaines personnes partagent leur liste avec moi.
async function likedTitles(userId: string, mine: SupabaseClient): Promise<Liked[]> {
  const [films, episodes] = await Promise.all([
    mine.from('watch_entries').select('rating, updated_at, titles!inner(external_id, title)')
      .eq('user_id', userId).gte('rating', LIKED_FROM)
      .order('rating', { ascending: false }).order('updated_at', { ascending: false }).limit(LIKED_COUNT),
    // Une série n'a pas de note : on prend la moyenne de mes notes d'épisodes.
    mine.from('episode_entries').select('rating, updated_at, episodes!inner(titles!inner(external_id, title))')
      .eq('user_id', userId).not('rating', 'is', null)
      .order('updated_at', { ascending: false }).limit(MAX_RATED_EPISODES),
  ]);
  const error = films.error ?? episodes.error;
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);

  const liked = new Map<string, Liked>();
  const series = new Map<string, { title: string; date: string; ratings: number[] }>();
  for (const row of episodes.data as unknown as { rating: number; updated_at: string; episodes: { titles: LikedTitle } }[]) {
    const { external_id: id, title } = row.episodes.titles;
    const found = series.get(id) ?? { title, date: row.updated_at, ratings: [] };
    found.ratings.push(row.rating);
    series.set(id, found);
  }
  for (const [id, { title, date, ratings }] of series) {
    const rating = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
    if (rating >= LIKED_FROM) liked.set(id, { external_id: id, title, rating, date });
  }
  for (const row of films.data as unknown as { rating: number; updated_at: string; titles: LikedTitle }[]) {
    liked.set(row.titles.external_id, { ...row.titles, rating: row.rating, date: row.updated_at });
  }
  return [...liked.values()]
    .filter(({ external_id: id }) => /^(movie|tv):\d+$/.test(id))
    .sort((a, b) => b.rating - a.rating || (a.date < b.date ? 1 : -1))
    .slice(0, LIKED_COUNT);
}

// Les titres que TMDB recommande pour chaque titre aimé. TMDB ne reçoit qu'un
// numéro de film ou de série, jamais une identité. Le cache est commun à tout le
// monde : il dit « pour ce film, voici les recommandations », jamais qui l'aime.
async function recommendations(
  request: ForYouRequest, liked: Liked[], userId: string, token: string, db: SupabaseClient,
): Promise<Map<string, StoredTitle[]> | Exclude<Answer, 'ok'>> {
  const keyOf = (id: string) => `reco:${id}`;
  const { data, error } = await db.from('catalog_cache').select('key, payload, updated_at')
    .in('key', liked.map(({ external_id: id }) => keyOf(id)));
  if (error) console.error('Cache illisible :', error.code);
  const known = new Map((data ?? []).map((row) => [row.key as string, row]));
  const isFresh = (id: string) => {
    const row = known.get(keyOf(id));
    return row !== undefined && Date.now() - Date.parse(row.updated_at) < FOR_YOU_CACHE_DAYS * 86_400_000;
  };
  const missing = liked.filter(({ external_id: id }) => !isFresh(id));

  // Compte même si tout est en cache : cette demande lit plusieurs tables.
  const answer = await askLimit(request, userId, db, missing.length);
  if (answer === 'user' || answer === 'broken') return answer;

  const found = new Map(liked.flatMap(({ external_id: id }) => {
    const row = known.get(keyOf(id));
    return row ? [[id, row.payload as StoredTitle[]] as const] : [];
  }));
  // Plafond de l'app atteint : on se contente de ce qu'on a, même un peu ancien.
  if (answer === 'app') return found.size > 0 ? found : answer;

  const answers = await Promise.allSettled(missing.map(async ({ external_id: id }) => {
    const [kind, number] = id.split(':') as ['movie' | 'tv', string];
    const page = withKind(await askTmdb<TmdbPage>(`/${kind}/${number}/recommendations`, token), kind);
    const items = (page.results ?? [])
      .filter((item) => !item.genre_ids?.some((genre) => genre === GENRE_NEWS || genre === GENRE_TALK));
    return { id, items };
  }));
  const received = answers.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  const failed = answers.find((result) => result.status === 'rejected');
  if (failed) {
    console.error('Recommandations incomplètes :', failed.reason instanceof Error ? failed.reason.message : failed.reason);
    if (received.length === 0 && found.size === 0) throw new Error('aucune recommandation reçue');
  }
  if (received.length === 0) return found;

  const saved = await storeTitles(received.flatMap(({ items }) => items), db);
  const byId = new Map(saved.map((title) => [title.external_id, title]));
  for (const { id, items } of received) {
    found.set(id, items.flatMap((item) => byId.get(`${item.media_type}:${item.id}`) ?? []));
  }
  const now = new Date().toISOString();
  const cached = await db.from('catalog_cache')
    .upsert(received.map(({ id }) => ({ key: keyOf(id), payload: found.get(id), updated_at: now })));
  if (cached.error) console.error('Cache non enregistré :', cached.error.code);
  return found;
}

async function forYou(request: ForYouRequest, userId: string, token: string, mine: SupabaseClient, db: SupabaseClient) {
  const liked = await likedTitles(userId, mine);
  // "rated" permet à l'app d'expliquer pourquoi la rangée est vide.
  if (liked.length === 0) return Response.json({ rated: false, titles: [] });

  const found = await recommendations(request, liked, userId, token, db);
  if (typeof found === 'string') return refuse(found);

  // Un titre de chaque liste à tour de rôle, pour ne pas voir que des suites du
  // premier film. Un titre recommandé deux fois n'apparaît qu'une fois.
  const titles = new Map<string, StoredTitle & { because: string }>();
  const lists = liked.map(({ external_id: id, title }) => ({ because: title, list: found.get(id) ?? [] }));
  for (let place = 0; lists.some(({ list }) => place < list.length); place++) {
    for (const { because, list } of lists) {
      const title = list[place];
      if (title && !titles.has(title.id)) titles.set(title.id, { ...title, because });
    }
  }
  if (titles.size === 0) return Response.json({ rated: true, titles: [] });

  // Sans ce qui est déjà dans ma liste : à voir, en cours, vu ou abandonné.
  const { data, error } = await mine.from('watch_entries').select('title_id')
    .eq('user_id', userId).in('title_id', [...titles.keys()]);
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);
  for (const { title_id: id } of data) titles.delete(id);
  return Response.json({ rated: true, titles: [...titles.values()].slice(0, FOR_YOU_COUNT) });
}

// Range des titres dans la base et les renvoie dans le même ordre.
async function storeTitles(items: TmdbItem[], db: SupabaseClient) {
  // On garde les films et séries (pas les personnes), sans contenu adulte.
  // La Map évite d'enregistrer deux fois le même titre.
  const rows = new Map<string, ReturnType<typeof toRow>>();
  for (const item of items) {
    if ((item.media_type !== 'movie' && item.media_type !== 'tv') || item.adult) continue;
    const row = toRow(item);
    if (row.title) rows.set(row.external_id, row);
  }

  if (rows.size === 0) return [];

  const { data, error } = await db
    .from('titles')
    // Toujours dans le même ordre : deux appels en même temps ne se bloquent pas.
    .upsert([...rows.values()].sort((a, b) => (a.external_id < b.external_id ? -1 : 1)), { onConflict: 'provider,external_id' })
    .select('id, external_id, media_type, title, original_title, overview, poster_path, release_date');
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);

  // On remet les titres dans l'ordre choisi par TMDB.
  const order = [...rows.keys()];
  return data.sort((a, b) => order.indexOf(a.external_id) - order.indexOf(b.external_id));
}

async function saveTitles(tmdb: TmdbPage, page: number, db: SupabaseClient) {
  return Response.json({
    titles: await storeTitles(tmdb.results ?? [], db),
    page,
    total_pages: Math.min(tmdb.total_pages ?? 1, MAX_PAGE),
  });
}

// ---------- Acteurs ----------
const PERSON_COLUMNS = 'id, name, profile_path';

// Range des acteurs dans la base et les renvoie dans le même ordre.
async function storePeople(people: TmdbPerson[], db: SupabaseClient) {
  const rows = new Map(people.filter((person) => person.name && !person.adult).map((person) => [String(person.id), {
    provider: 'tmdb',
    external_id: String(person.id),
    name: person.name,
    profile_path: person.profile_path || null,
    updated_at: new Date().toISOString(),
  }]));
  if (rows.size === 0) return [];
  const { data, error } = await db
    .from('people')
    .upsert([...rows.values()], { onConflict: 'provider,external_id' })
    .select(`external_id, ${PERSON_COLUMNS}`);
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);
  const order = [...rows.keys()];
  return data
    .sort((a, b) => order.indexOf(a.external_id) - order.indexOf(b.external_id))
    .map(({ id, name, profile_path }) => ({ id, name, profile_path }));
}

async function listPeople(request: PeopleRequest, token: string, db: SupabaseClient) {
  if (request.action === 'cast') {
    const { data: title, error } = await db
      .from('titles').select('external_id').eq('id', request.titleId).maybeSingle();
    if (error) throw new Error(`base de données, ${error.code} ${error.message}`);
    const found = /^(movie|tv):(\d+)$/.exec(title?.external_id ?? '');
    if (!found) return fail(404, 'Titre introuvable.');

    // Pour une série, "aggregate_credits" couvre toutes les saisons.
    const path = found[1] === 'tv' ? `/tv/${found[2]}/aggregate_credits` : `/movie/${found[2]}/credits`;
    const tmdb = await askTmdb<{ cast?: TmdbPerson[] }>(path, token);
    // On n'envoie jamais les noms de personnages : ils peuvent spoiler.
    const main = (tmdb.cast ?? []).sort((a, b) => (a.order ?? 999) - (b.order ?? 999)).slice(0, MAX_CAST);
    return Response.json({ cast: await storePeople(main, db) });
  }

  const { data: known, error } = await db
    .from('people').select('external_id').eq('id', request.personId).maybeSingle();
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);
  if (!known || !/^\d+$/.test(known.external_id)) return fail(404, 'Acteur introuvable.');

  const tmdb = await askTmdb<TmdbPerson & { combined_credits?: { cast?: TmdbItem[] } }>(
    `/person/${known.external_id}`, token, { append_to_response: 'combined_credits' });
  const [person] = await storePeople([tmdb], db);
  if (!person) return fail(404, 'Acteur introuvable.');

  // Les plus connus d'abord. Sans les journaux et talk-shows, où il est invité.
  const credits = new Map<string, TmdbItem>();
  for (const item of tmdb.combined_credits?.cast ?? []) {
    if ((item.media_type !== 'movie' && item.media_type !== 'tv') || item.adult) continue;
    if (item.genre_ids?.some((id) => id === GENRE_NEWS || id === GENRE_TALK)) continue;
    credits.set(`${item.media_type}:${item.id}`, item); // plusieurs rôles dans un même titre = une fois
  }
  const best = [...credits.values()]
    .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0))
    .slice(0, MAX_FILMOGRAPHY);
  return Response.json({ person, titles: await storeTitles(best, db), total: credits.size });
}

// ---------- Saisons et épisodes d'une série ----------
async function listSeries(request: SeriesRequest, token: string, db: SupabaseClient) {
  const { data: title, error } = await db
    .from('titles').select('external_id').eq('id', request.titleId).maybeSingle();
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);

  const seriesId = /^tv:(\d+)$/.exec(title?.external_id ?? '')?.[1];
  if (!seriesId) return fail(404, 'Série introuvable.');

  if (request.action === 'seasons') {
    const tmdb = await askTmdb<{ seasons?: TmdbSeason[] }>(`/tv/${seriesId}`, token);
    const seasons = (tmdb.seasons ?? [])
      .filter((season) => (season.episode_count ?? 0) > 0)
      .map((season) => ({
        season_number: season.season_number,
        name: season.name || `Saison ${season.season_number}`,
        episode_count: season.episode_count,
        air_date: season.air_date || null,
      }))
      // La saison 0 (épisodes spéciaux) va à la fin.
      .sort((a, b) => (a.season_number || Infinity) - (b.season_number || Infinity));
    return Response.json({ seasons });
  }

  const tmdb = await askTmdb<{ episodes?: TmdbEpisode[] }>(`/tv/${seriesId}/season/${request.season}`, token);
  const rows = (tmdb.episodes ?? []).map((episode) => ({
    title_id: request.titleId,
    provider: 'tmdb',
    external_id: String(episode.id),
    season_number: request.season,
    episode_number: episode.episode_number,
    name: episode.name || `Épisode ${episode.episode_number}`,
    overview: episode.overview || null,
    still_path: episode.still_path || null,
    air_date: episode.air_date || null,
    updated_at: new Date().toISOString(),
  }));
  if (rows.length === 0) return Response.json({ episodes: [] });

  const saved = await db
    .from('episodes')
    .upsert(rows, { onConflict: 'provider,external_id' })
    .select('id, title_id, season_number, episode_number, name, overview, still_path, air_date');
  if (saved.error) throw new Error(`base de données, ${saved.error.code} ${saved.error.message}`);

  return Response.json({ episodes: saved.data.sort((a, b) => a.episode_number - b.episode_number) });
}

export default {
  // auth: 'user' = seules les personnes connectées peuvent appeler la fonction.
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'Méthode non autorisée.');

    const request = readRequest(await req.json().catch(() => null));
    if (!request) return fail(400, 'Demande incorrecte.');
    const userId = ctx.userClaims?.id;
    if (!userId) return fail(401, 'Connexion nécessaire.');

    const token = Deno.env.get('TMDB_READ_TOKEN');
    if (!token) {
      console.error('Le secret TMDB_READ_TOKEN est absent.');
      return fail(500, 'Le catalogue n’est pas encore configuré.');
    }

    try {
      // supabaseAdmin a tous les droits : on ne l'utilise que pour le catalogue et
      // les compteurs. Mes notes et ma liste se lisent avec mes propres droits.
      const db = ctx.supabaseAdmin as unknown as SupabaseClient;
      const mine = ctx.supabase as unknown as SupabaseClient;
      if (request.action === 'home') return await home(request, userId, token, db);
      if (request.action === 'for_you') return await forYou(request, userId, token, mine, db);
      const answer = await askLimit(request, userId, db);
      if (answer !== 'ok') return refuse(answer);
      if (request.action === 'cast' || request.action === 'person') return await listPeople(request, token, db);
      if (request.action === 'seasons' || request.action === 'episodes') return await listSeries(request, token, db);
      const found = request.action === 'discover' ? await discoverTitles(request, token)
        : request.action === 'search' ? await searchTitles(request, token)
        : request.action === 'row' ? await rowTitles(request.type, request.page, token)
        : await trending('all', request.page, token);
      return await saveTitles(found, request.page, db);
    } catch (error) {
      // Le détail reste dans les journaux du serveur, pas dans l'app.
      console.error('Erreur catalogue :', error instanceof Error ? error.message : error);
      return fail(502, UNAVAILABLE);
    }
  }),
};
