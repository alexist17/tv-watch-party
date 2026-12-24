import { FunctionsHttpError } from '@supabase/supabase-js';
import { hasFilters, type DiscoverFilters } from './discoverFilters';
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
};

export const TITLE_COLUMNS =
  'id, external_id, media_type, title, original_title, overview, poster_path, release_date';

type CatalogPage = { titles: Title[]; page: number; total_pages: number };

export type WatchStatus = 'watchlist' | 'watching' | 'completed' | 'dropped';
export type WatchEntry = { id: string; status: WatchStatus; rating: number | null };

export const MEDIA_LABELS: Record<MediaType, string> = {
  movie: 'Film',
  tv: 'Série',
  anime: 'Anime',
  documentary: 'Documentaire',
};

const NETWORK_ERROR = 'Connexion impossible. Vérifie ton accès à Internet.';

export function posterUrl(path: string | null, size: 'w342' | 'w500') {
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

// Les filtres ne s'appliquent pas à une recherche. Sans recherche ni filtre : les populaires de la semaine.
export function fetchCatalog(query: string, filters: DiscoverFilters, page: number) {
  if (query) return invokeCatalog<CatalogPage>({ action: 'search', query, page });
  if (hasFilters(filters)) return invokeCatalog<CatalogPage>({ action: 'discover', ...filters, page });
  return invokeCatalog<CatalogPage>({ action: 'popular', page });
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

export async function removeEntry(entryId: string) {
  const { error } = await supabase.from('watch_entries').delete().eq('id', entryId);
  if (error) throw new Error('Suppression impossible. Réessaie.');
}
