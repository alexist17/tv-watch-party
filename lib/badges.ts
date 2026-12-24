import { supabase } from './supabase';

export type Badge = {
  id: string;
  title: string;
  icon: string;
  description: string; // le prochain palier, ou le dernier gagné si tout est gagné
  progress: number;
  goal: number | null; // vide = tous les paliers sont gagnés
  earned: { goal: number; earned_at: string }[]; // du plus petit au plus grand
};

// PGRST202 = cette fonction n'existe pas dans la base.
const MISSING = 'PGRST202';

// Mes badges et ma progression. C'est la base qui les donne, jamais l'app.
export async function fetchBadges(): Promise<Badge[]> {
  const { data, error } = await supabase.rpc('my_badge_tiers');
  const badges = error?.code === MISSING ? await fetchOldBadges() : data;
  if (!badges) throw new Error('Impossible de charger tes succès.');
  // Il y a toujours des badges à montrer : une liste vide veut dire que la
  // limite d'appels est atteinte.
  if (badges.length === 0) throw new Error('Tu vas un peu vite. Réessaie dans un instant.');
  return badges;
}

// Avant le fichier SQL 09h, un badge n'a qu'un palier. À retirer ensuite.
async function fetchOldBadges(): Promise<Badge[] | null> {
  type OldBadge = Omit<Badge, 'goal' | 'earned'> & { goal: number; earned_at: string | null };
  const { data } = await supabase.rpc('my_badges');
  return (data as OldBadge[] | null)?.map(({ goal, earned_at, ...badge }) => ({
    ...badge, goal: earned_at ? null : goal, earned: earned_at ? [{ goal, earned_at }] : [],
  })) ?? null;
}
