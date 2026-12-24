import type { Title } from './catalog';
import { fetchEpisodes, fetchSeasons, fetchWatchedPositions, type Episode, type Season } from './episodes';
import { findNextEpisode } from './nextEpisode';
import { supabase } from './supabase';

export type ResumeItem = { title: Title; next: Episode; done: number; total: number };

const MAX_SERIES = 8;
const ONE_HOUR = 60 * 60 * 1000;

// Les saisons et épisodes changent rarement : on les garde une heure en mémoire
// pour ne pas interroger TMDB à chaque retour sur l'accueil.
const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function remember<T>(name: string, load: () => Promise<T>): Promise<T> {
  const found = cache.get(name);
  if (found && Date.now() - found.at < ONE_HOUR) return found.value as Promise<T>;
  const value = load();
  cache.set(name, { at: Date.now(), value });
  value.catch(() => cache.delete(name)); // une erreur n'est pas gardée
  return value;
}

async function buildItem(title: Title): Promise<ResumeItem | null> {
  const [seasons, watched] = await Promise.all([
    remember(`seasons:${title.id}`, () => fetchSeasons(title.id)),
    fetchWatchedPositions(title.id),
  ]);
  const loadEpisodes = (season: Season) =>
    remember(`episodes:${title.id}:${season.season_number}`, () => fetchEpisodes(title.id, season.season_number));
  const next = await findNextEpisode(seasons, watched, loadEpisodes);
  if (!next) return null;

  const regular = seasons.filter((season) => season.season_number > 0);
  return {
    title,
    next,
    done: watched.filter((p) => p.season_number > 0).length,
    total: regular.reduce((sum, season) => sum + season.episode_count, 0),
  };
}

// Mes séries en cours, la dernière regardée en premier. Une série à jour n'apparaît pas.
export async function fetchResume(userId: string): Promise<ResumeItem[]> {
  const [entries, recent] = await Promise.all([
    supabase
      .from('watch_entries')
      .select('title_id, titles!inner(id, external_id, media_type, title, original_title, overview, poster_path, release_date)')
      .eq('user_id', userId)
      .eq('status', 'watching')
      .like('titles.external_id', 'tv:%')
      .order('updated_at', { ascending: false }),
    supabase
      .from('episode_entries')
      .select('episodes!inner(title_id)')
      .order('created_at', { ascending: false })
      .limit(1000),
  ]);
  if (entries.error || recent.error) throw new Error('Impossible de charger tes séries en cours.');

  const order = [...new Set((recent.data as unknown as { episodes: { title_id: string } }[]).map((r) => r.episodes.title_id))];
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const titles = (entries.data as unknown as { titles: Title }[])
    .map((row) => row.titles)
    .sort((a, b) => rank(a.id) - rank(b.id))
    .slice(0, MAX_SERIES);

  // Si une série échoue, les autres s'affichent quand même.
  const results = await Promise.allSettled(titles.map(buildItem));
  if (results.length > 0 && results.every((result) => result.status === 'rejected')) {
    throw new Error('Impossible de charger tes séries en cours.');
  }
  return results.flatMap((result) => (result.status === 'fulfilled' && result.value ? [result.value] : []));
}
