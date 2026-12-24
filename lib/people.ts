import { invokeCatalog, isSeries, refreshForYou, type Title, type WatchStatus } from './catalog';
import { today } from './episodes';
import { remember } from './remember';
import { supabase } from './supabase';

export type Person = { id: string; name: string; profile_path: string | null };
export type Filmography = { person: Person; titles: Title[]; total: number };

export function photoUrl(path: string | null) {
  return path ? `https://image.tmdb.org/t/p/w185${path}` : null;
}

// ---------- Catalogue (fonction serveur "catalog") ----------

export function fetchCast(titleId: string) {
  return remember(`cast:${titleId}`, async () =>
    (await invokeCatalog<{ cast: Person[] }>({ action: 'cast', title_id: titleId })).cast);
}

export function fetchFilmography(personId: string) {
  return remember(`person:${personId}`, () => invokeCatalog<Filmography>({ action: 'person', person_id: personId }));
}

// ---------- Mes acteurs préférés (moi seulement, grâce à la RLS) ----------

export async function fetchFavorites(userId: string): Promise<Person[]> {
  const { data, error } = await supabase
    .from('favorite_people')
    .select('people!inner(id, name, profile_path)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Impossible de charger tes acteurs préférés.');
  return (data as unknown as { people: Person }[]).map((row) => row.people);
}

export async function setFavorite(userId: string, personId: string, favorite: boolean) {
  const table = supabase.from('favorite_people');
  const { error } = favorite
    ? await table.insert({ user_id: userId, person_id: personId })
    : await table.delete().match({ user_id: userId, person_id: personId });
  // 23505 = déjà ajouté, par exemple depuis un autre téléphone.
  if (error?.message === 'limite_favoris') throw new Error('Tu as déjà 50 acteurs préférés. Retires-en un pour ajouter celui-ci.');
  if (error && error.code !== '23505') throw new Error('Enregistrement impossible. Réessaie.');
  refreshForYou(userId); // un acteur préféré change « Pour toi »
}

// ---------- Actions groupées ----------

export type BulkStatus = 'watchlist' | 'completed';
export const BULK_LIMIT = 50; // la base refuse au-delà

// Les titres qu'une action groupée peut changer. Même règle que dans la base (fichier 09c).
export function eligibleTitles(titles: Title[], statuses: Map<string, WatchStatus>, action: BulkStatus) {
  return titles.filter((title) => {
    const status = statuses.get(title.id);
    if (action === 'watchlist') return !status;
    return !isSeries(title) && !!title.release_date && title.release_date <= today() && (!status || status === 'watchlist');
  });
}

// Renvoie le nombre de titres vraiment changés.
export async function bulkTrack(personId: string, titleIds: string[], status: BulkStatus): Promise<number> {
  const { data, error } = await supabase.rpc('bulk_track', { p_person: personId, p_titles: titleIds, p_status: status });
  if (data?.status === 'ok') return data.changed;
  if (data?.status === 'too_fast') throw new Error('Tu peux faire 5 actions groupées par heure. Réessaie un peu plus tard.');
  throw new Error(error ? 'Enregistrement impossible. Vérifie ta connexion et réessaie.' : 'Cette action n’est pas possible.');
}
