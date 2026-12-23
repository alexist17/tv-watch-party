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
};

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
type SeriesRequest =
  | { action: 'seasons'; titleId: string }
  | { action: 'episodes'; titleId: string; season: number };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UNAVAILABLE = 'Le catalogue est momentanément indisponible.';

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

// Contrôle ce que l'app envoie. Renvoie null si la demande est incorrecte.
function readRequest(body: unknown): ListRequest | SeriesRequest | null {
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
async function listTitles(request: ListRequest, token: string, db: SupabaseClient) {
  const params: Record<string, string> = { page: String(request.page) };
  if (request.action === 'search') Object.assign(params, { query: request.query, include_adult: 'false' });

  const tmdb = await askTmdb<{ results?: TmdbItem[]; total_pages?: number }>(
    request.action === 'search' ? '/search/multi' : '/trending/all/week', token, params);

  // On garde les films et séries (pas les personnes), sans contenu adulte.
  // La Map évite d'enregistrer deux fois le même titre.
  const rows = new Map<string, ReturnType<typeof toRow>>();
  for (const item of tmdb.results ?? []) {
    if ((item.media_type !== 'movie' && item.media_type !== 'tv') || item.adult) continue;
    const row = toRow(item);
    if (row.title) rows.set(row.external_id, row);
  }

  const totalPages = Math.min(tmdb.total_pages ?? 1, MAX_PAGE);
  if (rows.size === 0) return Response.json({ titles: [], page: request.page, total_pages: totalPages });

  const { data, error } = await db
    .from('titles')
    .upsert([...rows.values()], { onConflict: 'provider,external_id' })
    .select('id, external_id, media_type, title, original_title, overview, poster_path, release_date');
  if (error) throw new Error(`base de données, ${error.code} ${error.message}`);

  // On remet les titres dans l'ordre choisi par TMDB.
  const order = [...rows.keys()];
  const titles = data.sort((a, b) => order.indexOf(a.external_id) - order.indexOf(b.external_id));
  return Response.json({ titles, page: request.page, total_pages: totalPages });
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
        : await listTitles(request, token, db);
    } catch (error) {
      // Le détail reste dans les journaux du serveur, pas dans l'app.
      console.error('Erreur catalogue :', error instanceof Error ? error.message : error);
      return fail(502, UNAVAILABLE);
    }
  }),
};
