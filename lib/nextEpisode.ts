import type { Episode, Season } from './episodes';

export type Position = { season_number: number; episode_number: number };

const key = (p: Position) => `${p.season_number}:${p.episode_number}`;

// Trouve le prochain épisode à regarder : celui qui suit le plus avancé déjà vu.
// S'il n'y a rien après, on propose un épisode sauté. null = la série est à jour.
// Les épisodes spéciaux (saison 0) sont ignorés.
export async function findNextEpisode(
  seasons: Season[],
  watched: Position[],
  loadEpisodes: (season: Season) => Promise<Episode[]>,
): Promise<Episode | null> {
  const regular = seasons.filter((s) => s.season_number > 0).sort((a, b) => a.season_number - b.season_number);
  const seen = watched.filter((p) => p.season_number > 0);
  const seenKeys = new Set(seen.map(key));
  const last = seen.reduce<Position>(
    (max, p) =>
      p.season_number > max.season_number ||
      (p.season_number === max.season_number && p.episode_number > max.episode_number) ? p : max,
    { season_number: 0, episode_number: 0 },
  );
  const seenIn = (season: Season) => seen.filter((p) => p.season_number === season.season_number).length;
  const isAfter = (p: Position) =>
    p.season_number > last.season_number ||
    (p.season_number === last.season_number && p.episode_number > last.episode_number);

  // D'abord la suite, puis les épisodes sautés. Une saison entièrement vue n'est pas chargée.
  const unfinished = regular.filter((season) => seenIn(season) < season.episode_count);
  for (const season of unfinished.filter((s) => s.season_number >= last.season_number)) {
    const next = (await loadEpisodes(season)).find((episode) => isAfter(episode) && !seenKeys.has(key(episode)));
    if (next) return next;
  }
  for (const season of unfinished) {
    const skipped = (await loadEpisodes(season)).find((episode) => !seenKeys.has(key(episode)));
    if (skipped) return skipped;
  }
  return null;
}
