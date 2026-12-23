// =====================================================================
// Fonction serveur "catalog" : le catalogue de films et séries.
// Elle tourne chez Supabase, pas dans le téléphone.
//
// 1. Elle vérifie que la personne est connectée.
// 2. Elle interroge TMDB avec une clé secrète, connue du serveur seulement.
// 3. Elle range les titres et les épisodes dans la base et les renvoie à l'app.
//
// Demandes acceptées (méthode POST) :
//   { "action": "popular", "page": 1 }
//   { "action": "search", "query": "matrix", "page": 1 }
//   { "action": "discover", "sort": "new", "type": "tv", "genre": "drama", "page": 1 }
//       sort  : popular, new, top, upcoming
//       type  : all, movie, tv, anime, documentary
//       genre : une clé de la liste GENRES, ou null
//   { "action": "seasons", "title_id": "..." }                      liste des saisons
//   { "action": "episodes", "title_id": "...", "season_number": 1 }  épisodes d'une saison
//
// Secret à créer dans Supabase : TMDB_READ_TOKEN
// (sur TMDB : "Jeton d'accès en lecture à l'API"). Ne jamais l'écrire ici.
// =====================================================================

import { withSupabase } from 'npm:@supabase/server@1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const TMDB_URL = 'https://api.themoviedb.org/3';
const MAX_PAGE = 50;
const MAX_QUERY_LENGTH = 100;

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
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  popularity?: number;
  vote_average?: number;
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

type ListRequest = { action: 'popular' | 'search'; query: string; page: number };
type DiscoverRequest = {
  action: 'discover';
  sort: (typeof SORTS)[number];
  type: (typeof TYPES)[number];
  genre: keyof typeof GENRES | null;
  page: number;
};
type SeriesRequest =
  | { action: 'seasons'; titleId: string }
  | { action: 'episodes'; titleId: string; season: number };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UNAVAILABLE = 'Le catalogue est momentanément indisponible.';

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

// Contrôle ce que l'app envoie. Renvoie null si la demande est incorrecte.
function readRequest(body: unknown): ListRequest | DiscoverRequest | SeriesRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { action, query, page = 1, title_id: titleId, season_number: season } = body as Record<string, unknown>;

  if (action === 'seasons' || action === 'episodes') {
    if (typeof titleId !== 'string' || !UUID.test(titleId)) return null;
    if (action === 'seasons') return { action, titleId };
    if (typeof season !== 'number' || !Number.isInteger(season) || season < 0 || season > 10000) return null;
    return { action, titleId, season };
  }

  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > MAX_PAGE) return null;
  if (action === 'popular') return { action, query: '', page };
  if (action === 'discover') {
    const { sort, type, genre = null } = body as Record<string, unknown>;
    if (!SORTS.includes(sort as DiscoverRequest['sort']) || !TYPES.includes(type as DiscoverRequest['type'])) return null;
    if (genre !== null && (typeof genre !== 'string' || !Object.hasOwn(GENRES, genre))) return null;
    return { action, sort, type, genre, page } as DiscoverRequest;
  }
  if (action === 'search' && typeof query === 'string') {
    const text = query.trim();
    if (text.length >= 1 && text.length <= MAX_QUERY_LENGTH) return { action, query: text, page };
  }
  return null;
}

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

function mediaTypeOf(item: TmdbItem) {
  const genres = item.genre_ids ?? [];
  if (genres.includes(GENRE_DOCUMENTARY)) return 'documentary';
  if (genres.includes(GENRE_ANIMATION) && item.original_language === 'ja') return 'anime';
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
    updated_at: new Date().toISOString(),
  };
}

// ---------- Titres populaires et recherche ----------
function listTitles(request: ListRequest, token: string) {
  const page = String(request.page);
  return request.action === 'search'
    ? askTmdb<TmdbPage>('/search/multi', token, { page, query: request.query, include_adult: 'false' })
    : askTmdb<TmdbPage>('/trending/all/week', token, { page });
}

// ---------- Découvrir avec des filtres ----------
// La date du jour, plus ou moins quelques jours, au format 2026-12-24.
function dayFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function discoverTitles(request: DiscoverRequest, token: string): Promise<TmdbPage> {
  const { sort, type, genre, page } = request;

  // Un anime = animation + langue japonaise. Même règle que mediaTypeOf.
  const required = type === 'anime' ? GENRE_ANIMATION : type === 'documentary' ? GENRE_DOCUMENTARY : null;
  const kinds = type === 'movie' || type === 'tv' ? [type] : (['movie', 'tv'] as const);

  // TMDB sépare les films et les séries : on pose une question pour chacun.
  const questions = kinds.flatMap((kind) => {
    const ids: number[] | null = genre && GENRES[genre][kind];
    // Dans "with_genres", "|" veut dire "ou" et "," veut dire "et". On ne peut
    // pas mélanger les deux : s'il faut les deux, on pose une question par genre.
    const filters = !ids ? [required ? String(required) : '']
      : ids.length === 0 ? []
      : required ? ids.map((id) => `${required},${id}`)
      : [ids.join('|')];
    return filters.map((withGenres) => ({ kind, withGenres }));
  });

  const pages = await Promise.all(questions.map(async ({ kind, withGenres }) => {
    const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
    const params: Record<string, string> = {
      page: String(page),
      include_adult: 'false',
      sort_by: sort === 'top' ? 'vote_average.desc' : 'popularity.desc',
    };
    if (withGenres) params.with_genres = withGenres;
    if (type === 'anime') params.with_original_language = 'ja';
    if (sort === 'top') {
      params['vote_count.gte'] = String(type === 'documentary' ? MIN_VOTES_DOCUMENTARY : MIN_VOTES);
    } else if (sort === 'new') {
      params[`${date}.gte`] = dayFromNow(-NEW_DAYS);
      params[`${date}.lte`] = dayFromNow(0);
    } else if (sort === 'upcoming') {
      params[`${date}.gte`] = dayFromNow(1);
      params[`${date}.lte`] = dayFromNow(UPCOMING_DAYS);
    }
    const found = await askTmdb<TmdbPage>(`/discover/${kind}`, token, params);
    return {
      total_pages: found.total_pages,
      // Ici, TMDB ne précise pas le type : on l'ajoute.
      results: (found.results ?? []).map((item) => ({ ...item, media_type: kind })),
    };
  }));

  const score = (item: TmdbItem) => (sort === 'top' ? item.vote_average : item.popularity) ?? 0;
  return {
    total_pages: Math.max(1, ...pages.map((found) => found.total_pages ?? 1)),
    results: pages
      .flatMap((found) => found.results)
      // Les journaux et les talk-shows quotidiens rempliraient la liste.
      .filter((item) => !item.genre_ids?.some((id) => id === GENRE_NEWS || id === GENRE_TALK))
      .sort((a, b) => score(b) - score(a)),
  };
}

// Range les titres trouvés dans la base et les renvoie à l'app.
async function saveTitles(tmdb: TmdbPage, page: number, db: SupabaseClient) {
  // On garde les films et séries (pas les personnes), sans contenu adulte.
  // La Map évite d'enregistrer deux fois le même titre.
  const rows = new Map<string, ReturnType<typeof toRow>>();
  for (const item of tmdb.results ?? []) {
    if ((item.media_type !== 'movie' && item.media_type !== 'tv') || item.adult) continue;
    const row = toRow(item);
    if (row.title) rows.set(row.external_id, row);
  }

  const totalPages = Math.min(tmdb.total_pages ?? 1, MAX_PAGE);
  if (rows.size === 0) return Response.json({ titles: [], page, total_pages: totalPages });

  const { data, error } = await db
    .from('titles')
    .upsert([...rows.values()], { onConflict: 'provider,external_id' })
    .select('id, external_id, media_type, title, original_title, overview, poster_path, release_date');
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);

  // On remet les titres dans l'ordre choisi par TMDB.
  const order = [...rows.keys()];
  const titles = data.sort((a, b) => order.indexOf(a.external_id) - order.indexOf(b.external_id));
  return Response.json({ titles, page, total_pages: totalPages });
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

    const token = Deno.env.get('TMDB_READ_TOKEN');
    if (!token) {
      console.error('Le secret TMDB_READ_TOKEN est absent.');
      return fail(500, 'Le catalogue n’est pas encore configuré.');
    }

    try {
      // supabaseAdmin a tous les droits : on ne l'utilise que pour le catalogue.
      const db = ctx.supabaseAdmin as unknown as SupabaseClient;
      return request.action === 'seasons' || request.action === 'episodes'
        ? await listSeries(request, token, db)
        : await saveTitles(
          request.action === 'discover' ? await discoverTitles(request, token) : await listTitles(request, token),
          request.page, db);
    } catch (error) {
      // Le détail reste dans les journaux du serveur, pas dans l'app.
      console.error('Erreur catalogue :', error instanceof Error ? error.message : error);
      return fail(502, UNAVAILABLE);
    }
  }),
};
