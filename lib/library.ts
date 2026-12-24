import { isSeries, TITLE_COLUMNS, type Title, type WatchStatus } from './catalog';
import { today } from './episodes';
import { supabase } from './supabase';

// Mes données seulement : chaque lecture filtre sur mon identifiant, en plus de la RLS.

export type LibraryItem = { id: string; status: WatchStatus; rating: number | null; title: Title };

const PAGE = 1000; // Supabase renvoie au maximum 1000 lignes à la fois
const LIST_ERROR = 'Impossible de charger ta liste.';
const STATS_ERROR = 'Impossible de charger tes stats.';

type Result = PromiseLike<{ data: unknown; error: unknown }>;

async function readAll<T>(message: string, query: (from: number, to: number) => Result): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(message);
    rows.push(...(data as T[]));
    if ((data as T[]).length < PAGE) return rows;
  }
}

// ---------- Ma liste ----------

type EntryRow = { id: string; status: WatchStatus; rating: number | null; titles: Title };
const toItem = ({ titles, ...entry }: EntryRow): LibraryItem => ({ ...entry, title: titles });

// Tous mes titres, le dernier modifié en premier.
export async function fetchLibrary(userId: string): Promise<LibraryItem[]> {
  const rows = await readAll<EntryRow>(LIST_ERROR, (from, to) =>
    supabase
      .from('watch_entries')
      .select(`id, status, rating, titles!inner(${TITLE_COLUMNS})`)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .order('id')
      .range(from, to));
  return rows.map(toItem);
}

// Seulement les statuts, pour savoir ce qui est déjà dans ma liste.
export async function fetchStatuses(userId: string): Promise<Map<string, WatchStatus>> {
  const rows = await readAll<{ title_id: string; status: WatchStatus }>(LIST_ERROR, (from, to) =>
    supabase.from('watch_entries').select('title_id, status').eq('user_id', userId).order('id').range(from, to));
  return new Map(rows.map((row) => [row.title_id, row.status]));
}

// ---------- Mes stats ----------

export type MyStats = {
  films: number;
  episodes: number;
  series: number;
  average: number | null;
  streak: number;
  level: number;
  xp: number;
};

export async function fetchMyStats(userId: string): Promise<MyStats> {
  const [library, episodes, rated, progress] = await Promise.all([
    fetchLibrary(userId),
    supabase.from('episode_entries').select('episode_id', { count: 'exact', head: true }).eq('user_id', userId),
    readAll<{ rating: number }>(STATS_ERROR, (from, to) =>
      supabase
        .from('episode_entries')
        .select('rating')
        .eq('user_id', userId)
        .not('rating', 'is', null)
        .order('episode_id')
        .range(from, to)),
    supabase.from('user_stats').select('xp, level, current_streak').eq('user_id', userId).maybeSingle(),
  ]);
  if (episodes.error || progress.error) throw new Error(STATS_ERROR);

  const done = library.filter((item) => item.status === 'completed');
  const series = done.filter((item) => isSeries(item.title)).length;
  const ratings = [...library, ...rated].flatMap(({ rating }) => (rating === null ? [] : [rating]));
  return {
    films: done.length - series,
    episodes: episodes.count ?? 0,
    series,
    average: ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null,
    streak: progress.data?.current_streak ?? 0,
    level: progress.data?.level ?? 1,
    xp: progress.data?.xp ?? 0,
  };
}

// ---------- L'aperçu de l'accueil ----------

export type HomeSummary = { films: number; episodes: number; waiting: number; titles: Title[] };

export async function fetchHomeSummary(userId: string): Promise<HomeSummary> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6); // aujourd'hui et les 6 jours d'avant
  const [films, episodes, waiting] = await Promise.all([
    supabase
      .from('watch_entries')
      .select('id, titles!inner(external_id)', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'completed')
      .gte('completed_at', today(start))
      .like('titles.external_id', 'movie:%'),
    supabase
      .from('episode_entries')
      .select('episode_id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', start.toISOString()),
    supabase
      .from('watch_entries')
      .select(`id, status, rating, titles!inner(${TITLE_COLUMNS})`, { count: 'exact' })
      .eq('user_id', userId)
      .eq('status', 'watchlist')
      .order('updated_at', { ascending: false })
      .limit(10),
  ]);
  if (films.error || episodes.error || waiting.error) throw new Error('Impossible de charger ton résumé.');
  return {
    films: films.count ?? 0,
    episodes: episodes.count ?? 0,
    waiting: waiting.count ?? 0,
    titles: (waiting.data as unknown as EntryRow[]).map((row) => row.titles),
  };
}

// ---------- Mon historique ----------

type SeenEpisode = { id: string; season_number: number; episode_number: number; name: string };
// Un film vu, ou les épisodes d'une même série cochés le même jour.
export type HistoryItem = { key: string; title: Title; rating: number | null; episodes: SeenEpisode[] };
export type HistoryDay = { day: string; data: HistoryItem[] };
export type History = { days: HistoryDay[]; hasMore: boolean };

type FilmRow = { rating: number | null; completed_at: string | null; titles: Title };
type EpisodeRow = { rating: number | null; created_at: string; episodes: SeenEpisode & { titles: Title } };

// Les "limit" derniers films et les "limit" derniers épisodes, rangés par jour.
export async function fetchHistory(userId: string, limit: number): Promise<History> {
  const [films, episodes] = await Promise.all([
    supabase
      .from('watch_entries')
      .select(`rating, completed_at, titles!inner(${TITLE_COLUMNS})`)
      .eq('user_id', userId)
      .eq('status', 'completed')
      .like('titles.external_id', 'movie:%')
      .order('completed_at', { ascending: false, nullsFirst: false })
      .order('updated_at', { ascending: false })
      .limit(limit),
    supabase
      .from('episode_entries')
      .select(`rating, created_at, episodes!inner(id, season_number, episode_number, name, titles!inner(${TITLE_COLUMNS}))`)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .order('episode_id')
      .limit(limit),
  ]);
  if (films.error || episodes.error) throw new Error('Impossible de charger ton historique.');

  const filmRows = (films.data as unknown as FilmRow[]).map((row) => ({
    day: row.completed_at ?? '', // '' = date inconnue, tout à la fin
    title: row.titles, rating: row.rating, episode: null,
  }));
  const episodeRows = (episodes.data as unknown as EpisodeRow[]).map(({ episodes: { titles, ...episode }, ...row }) => ({
    day: today(new Date(row.created_at)), title: titles, rating: row.rating, episode,
  }));

  // S'il reste des lignes à charger, on s'arrête au jour le plus ancien déjà
  // connu des deux côtés : sinon des jours sembleraient vides de films ou d'épisodes.
  const cut = [filmRows, episodeRows]
    .map((rows) => (rows.length === limit ? rows[rows.length - 1].day : ''))
    .sort()[1];

  const days = new Map<string, Map<string, HistoryItem>>();
  for (const { day, title, rating, episode } of [...filmRows, ...episodeRows]) {
    if (day < cut) continue;
    if (!days.has(day)) days.set(day, new Map());
    const items = days.get(day)!;
    if (!items.has(title.id)) items.set(title.id, { key: `${day}:${title.id}`, title, rating, episodes: [] });
    if (episode) items.get(title.id)!.episodes.push(episode);
  }
  return {
    days: [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([day, items]) => ({
      day,
      data: [...items.values()].map((item) => ({
        ...item,
        episodes: item.episodes.sort((a, b) => a.season_number - b.season_number || a.episode_number - b.episode_number),
      })),
    })),
    hasMore: filmRows.length === limit || episodeRows.length === limit,
  };
}
