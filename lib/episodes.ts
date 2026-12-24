import { invokeCatalog, refreshForYou } from './catalog';
import type { Position } from './nextEpisode';
import { remember } from './remember';
import { supabase } from './supabase';

export type Season = { season_number: number; name: string; episode_count: number; air_date: string | null };

export type Episode = {
  id: string;
  title_id: string;
  season_number: number;
  episode_number: number;
  name: string;
  overview: string | null;
  still_path: string | null;
  air_date: string | null;
};

export type EpisodeStats = {
  episode_id: string;
  watched: boolean;
  my_rating: number | null;
  average: number | null;
  votes: number;
};

export type SeriesStats = {
  watched: number;
  my_average: number | null;
  my_votes: number;
  average: number | null;
  votes: number;
};

const SAVE_ERROR = 'Enregistrement impossible. Réessaie.';

export function stillUrl(path: string | null) {
  return path ? `https://image.tmdb.org/t/p/w780${path}` : null;
}

// Une date sur le téléphone (aujourd'hui par défaut), au format de la base (AAAA-MM-JJ).
export function today(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function isAired(episode: Episode) {
  return !episode.air_date || episode.air_date <= today();
}

// "2024-05-01" devient "01/05/2024"
export function formatDate(date: string) {
  return date.split('-').reverse().join('/');
}

export function formatAverage(value: number) {
  return `${value.toFixed(1).replace('.', ',')}/10`;
}

// ---------- Lecture ----------

export async function fetchSeasons(titleId: string) {
  return (await invokeCatalog<{ seasons: Season[] }>({ action: 'seasons', title_id: titleId })).seasons;
}

export function fetchEpisodes(titleId: string, season: number) {
  return remember(`episodes:${titleId}:${season}`, async () => {
    const body = { action: 'episodes', title_id: titleId, season_number: season };
    return (await invokeCatalog<{ episodes: Episode[] }>(body)).episodes;
  });
}

export async function fetchEpisode(id: string): Promise<(Episode & { series: string }) | null> {
  const { data, error } = await supabase
    .from('episodes')
    .select('id, title_id, season_number, episode_number, name, overview, still_path, air_date')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error('Impossible de charger cet épisode.');
  if (!data) return null;
  const { data: title } = await supabase.from('titles').select('title').eq('id', data.title_id).maybeSingle();
  return { ...data, series: title?.title ?? '' };
}

export async function fetchSeasonStats(titleId: string, season: number): Promise<EpisodeStats[]> {
  const { data, error } = await supabase.rpc('season_stats', { p_title_id: titleId, p_season: season });
  if (error) throw new Error('Impossible de charger les notes.');
  return data;
}

export async function fetchSeriesStats(titleId: string): Promise<SeriesStats> {
  const { data, error } = await supabase.rpc('series_stats', { p_title_id: titleId }).single();
  if (error) throw new Error('Impossible de charger les notes.');
  return data as SeriesStats;
}

// Mes épisodes vus d'une série. La RLS ne renvoie que mes propres lignes.
export async function fetchWatchedPositions(titleId: string): Promise<Position[]> {
  const PAGE = 1000; // Supabase renvoie au maximum 1000 lignes à la fois
  const positions: Position[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('episode_entries')
      .select('episode_id, episodes!inner(season_number, episode_number)')
      .eq('episodes.title_id', titleId)
      .order('episode_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('Impossible de charger ta progression.');
    positions.push(...(data as unknown as { episodes: Position }[]).map((row) => row.episodes));
    if (data.length < PAGE) return positions;
  }
}

export async function fetchWatchedBySeason(titleId: string): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  for (const { season_number } of await fetchWatchedPositions(titleId)) {
    counts.set(season_number, (counts.get(season_number) ?? 0) + 1);
  }
  return counts;
}

// ---------- Mon suivi (table "episode_entries", protégée par la RLS) ----------

// Une note vide (null) = épisode vu, mais pas noté.
export async function saveEpisode(userId: string, episodeId: string, rating: number | null) {
  refreshForYou(userId);
  const update = () =>
    supabase.from('episode_entries').update({ rating }).eq('user_id', userId).eq('episode_id', episodeId)
      .select('episode_id');

  const updated = await update();
  if (updated.error) throw new Error(SAVE_ERROR);
  if (updated.data.length > 0) return;

  const { error } = await supabase.from('episode_entries').insert({ user_id: userId, episode_id: episodeId, rating });
  if (!error) return;
  // 23505 = déjà ajouté entre-temps, par exemple depuis un autre téléphone.
  if (error.code === '23505' && !(await update()).error) return;
  throw new Error(SAVE_ERROR);
}

export async function unwatchEpisode(userId: string, episodeId: string) {
  const { error } = await supabase.from('episode_entries').delete().eq('user_id', userId).eq('episode_id', episodeId);
  if (error) throw new Error('Suppression impossible. Réessaie.');
}

// Marque plusieurs épisodes comme vus, sans toucher à ceux qui le sont déjà.
export async function watchEpisodes(userId: string, episodeIds: string[]) {
  refreshForYou(userId);
  const { error } = await supabase
    .from('episode_entries')
    .upsert(episodeIds.map((id) => ({ user_id: userId, episode_id: id })), {
      onConflict: 'user_id,episode_id',
      ignoreDuplicates: true,
    });
  if (error) throw new Error(SAVE_ERROR);
}
