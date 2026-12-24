import { FunctionsHttpError } from '@supabase/supabase-js';
import type { DiscoverFilters, RowType } from './discoverFilters';
import { forget, remember } from './remember';
import { supabase } from './supabase';

export type MediaType = 'movie' | 'tv' | 'anime' | 'documentary';

export type Title = {
  id: string;
  external_id: string;
  media_type: MediaType;
  title: string;
  original_title: string | null;
  overview: string | null;
  poster_path: string | null;
  release_date: string | null;
  because?: string; // « Pour toi » : le titre ou l'acteur à l'origine de l'idée
  reason?: 'liked' | 'actor' | 'seen';
};

export const TITLE_COLUMNS =
  'id, external_id, media_type, title, original_title, overview, poster_path, release_date';

export type CatalogPage = { titles: Title[]; page: number; total_pages: number };

export type WatchStatus = 'watchlist' | 'watching' | 'completed' | 'dropped';
export type WatchEntry = { id: string; status: WatchStatus; rating: number | null };

export const MEDIA_LABELS: Record<MediaType, string> = {
  movie: 'Film',
  tv: 'Série',
  anime: 'Anime',
  documentary: 'Documentaire',
};

const NETWORK_ERROR = 'Connexion impossible. Vérifie ton accès à Internet.';

export type PosterSize = 'w185' | 'w342' | 'w500';

export function posterUrl(path: string | null, size: PosterSize) {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : null;
}

// Les séries, animes et documentaires en plusieurs épisodes ont un numéro "tv:...".
export function isSeries(title: Title) {
  return title.external_id.startsWith('tv:');
}

export function yearOf(title: Title) {
  return title.release_date?.slice(0, 4) ?? null;
}

// ---------- Catalogue (passe par la fonction serveur "catalog") ----------

export async function invokeCatalog<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('catalog', { body });
  if (data && !error) return data;

  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    if (response.status === 401) throw new Error('Ta session a expiré. Reconnecte-toi.');
    const details = await response.json().catch(() => null);
    throw new Error(typeof details?.error === 'string' ? details.error : 'Le catalogue est indisponible.');
  }
  throw new Error(NETWORK_ERROR);
}

// Les titres d'une recherche ou d'un choix de filtres.
export function fetchCatalog(query: string, { minRating, ...filters }: DiscoverFilters, page: number) {
  const body = { ...filters, min_rating: minRating && Number(minRating), page };
  return query
    ? invokeCatalog<CatalogPage>({ action: 'search', query, ...body })
    : invokeCatalog<CatalogPage>({ action: 'discover', ...body });
}

export type DiscoverHome = { popular: CatalogPage; rows: { type: RowType; first: CatalogPage }[] };

// Les rangées de Découvrir. Le serveur les garde 6 heures, le téléphone 1 heure.
export function fetchDiscoverHome(): Promise<DiscoverHome> {
  return remember('discover', async () => {
    type Row = { type: RowType; titles: Title[]; total_pages: number };
    const found = await invokeCatalog<{ popular: Title[]; rows: Row[] }>({ action: 'home' });
    return {
      popular: { titles: found.popular, page: 1, total_pages: 1 },
      rows: found.rows.map(({ type, titles, total_pages }) => ({ type, first: { titles, page: 1, total_pages } })),
    };
  });
}

export type ForYou = { rated: boolean; titles: Title[] }; // rated = le serveur a de quoi proposer des idées

// « Pour toi ». Gardé une heure, ou jusqu'à ma prochaine note.
export function fetchForYou(userId: string) {
  return remember(forYouKey(userId), () => invokeCatalog<ForYou>({ action: 'for_you' }));
}

const forYouKey = (userId: string) => `for-you:${userId}`;
export const refreshForYou = (userId: string) => forget(forYouKey(userId));

// La suite d'une rangée.
export function fetchRow(type: RowType, page: number) {
  return invokeCatalog<CatalogPage>({ action: 'row', type, page });
}

export async function fetchTitle(id: string): Promise<Title | null> {
  const { data, error } = await supabase
    .from('titles')
    .select(TITLE_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error('Impossible de charger cette fiche.');
  return data;
}

// ---------- Suivi personnel (table "watch_entries", protégée par la RLS) ----------

const ENTRY_COLUMNS = 'id, status, rating';

// Le filtre sur user_id est nécessaire : les listes des profils publics sont lisibles.
export async function fetchEntry(userId: string, titleId: string): Promise<WatchEntry | null> {
  const { data, error } = await supabase
    .from('watch_entries')
    .select(ENTRY_COLUMNS)
    .eq('user_id', userId)
    .eq('title_id', titleId)
    .maybeSingle();
  if (error) throw new Error('Impossible de charger ta liste.');
  return data;
}

type EntryChanges = { status?: WatchStatus; rating?: number | null; completed_at?: string };

export async function saveEntry(userId: string, titleId: string, changes: EntryChanges): Promise<WatchEntry> {
  refreshForYou(userId); // une note ou un ajout change « Pour toi »
  const update = () =>
    supabase
      .from('watch_entries')
      .update(changes)
      .eq('user_id', userId)
      .eq('title_id', titleId)
      .select(ENTRY_COLUMNS)
      .maybeSingle();

  const updated = await update();
  if (updated.error) throw new Error('Enregistrement impossible. Réessaie.');
  if (updated.data) return updated.data;

  // Rien à mettre à jour : le titre n'est pas encore dans la liste, on l'ajoute.
  const inserted = await supabase
    .from('watch_entries')
    .insert({ user_id: userId, title_id: titleId, ...changes })
    .select(ENTRY_COLUMNS)
    .single();
  if (inserted.data) return inserted.data;

  // 23505 = ajouté entre-temps, par exemple depuis un autre téléphone.
  if (inserted.error.code === '23505') {
    const retried = await update();
    if (retried.data) return retried.data;
  }
  throw new Error('Enregistrement impossible. Réessaie.');
}

// Ajoute sans jamais modifier : un titre déjà vu ou en cours reste comme il est.
export async function addToWatchlist(userId: string, titleId: string) {
  const { error } = await supabase
    .from('watch_entries').insert({ user_id: userId, title_id: titleId, status: 'watchlist' });
  if (error && error.code !== '23505') throw new Error('Enregistrement impossible. Réessaie.');
}

export async function removeEntry(entryId: string) {
  const { error } = await supabase.from('watch_entries').delete().eq('id', entryId);
  if (error) throw new Error('Suppression impossible. Réessaie.');
}
