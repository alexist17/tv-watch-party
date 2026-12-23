// =====================================================================
// Fonction serveur "catalog" : le catalogue de films et séries.
// Elle tourne chez Supabase, pas dans le téléphone.
//
// 1. Elle vérifie que la personne est connectée.
// 2. Elle interroge TMDB avec une clé secrète, connue du serveur seulement.
// 3. Elle range les titres dans la table "titles" et les renvoie à l'app.
//
// Demandes acceptées (méthode POST) :
//   { "action": "popular", "page": 1 }
//   { "action": "search", "query": "matrix", "page": 1 }
//
// Secret à créer dans Supabase : TMDB_READ_TOKEN
// (sur TMDB : "Jeton d'accès en lecture à l'API"). Ne jamais l'écrire ici.
// =====================================================================

import { withSupabase } from 'npm:@supabase/server@1';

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

type CatalogRequest = { action: 'popular' | 'search'; query: string; page: number };

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

// Contrôle ce que l'app envoie. Renvoie null si la demande est incorrecte.
function readRequest(body: unknown): CatalogRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { action, query, page = 1 } = body as Record<string, unknown>;

  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > MAX_PAGE) return null;
  if (action === 'popular') return { action, query: '', page };
  if (action === 'search' && typeof query === 'string') {
    const text = query.trim();
    if (text.length >= 1 && text.length <= MAX_QUERY_LENGTH) return { action, query: text, page };
  }
  return null;
}

async function askTmdb(request: CatalogRequest, token: string) {
  const url = new URL(TMDB_URL + (request.action === 'search' ? '/search/multi' : '/trending/all/week'));
  url.searchParams.set('language', 'fr-FR');
  url.searchParams.set('page', String(request.page));
  if (request.action === 'search') {
    url.searchParams.set('query', request.query);
    url.searchParams.set('include_adult', 'false');
  }

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000), // on abandonne après 8 secondes
  });
  if (!response.ok) throw new Error(`TMDB a répondu ${response.status}`);
  return (await response.json()) as { results?: TmdbItem[]; total_pages?: number };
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

    let tmdb;
    try {
      tmdb = await askTmdb(request, token);
    } catch (error) {
      // Le détail reste dans les journaux du serveur, pas dans l'app.
      console.error('Erreur TMDB :', error instanceof Error ? error.message : error);
      return fail(502, 'Le catalogue est momentanément indisponible.');
    }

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

    // supabaseAdmin a tous les droits : on ne l'utilise que pour la table "titles".
    const { data, error } = await ctx.supabaseAdmin
      .from('titles')
      .upsert([...rows.values()], { onConflict: 'provider,external_id' })
      .select('id, external_id, media_type, title, original_title, overview, poster_path, release_date');

    if (error) {
      console.error('Erreur base de données :', error.code, error.message);
      return fail(500, 'Le catalogue est momentanément indisponible.');
    }

    // On remet les titres dans l'ordre choisi par TMDB.
    const order = [...rows.keys()];
    const titles = data.sort((a, b) => order.indexOf(a.external_id) - order.indexOf(b.external_id));

    return Response.json({ titles, page: request.page, total_pages: totalPages });
  }),
};
