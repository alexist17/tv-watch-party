import { supabase } from './supabase';

export type Badge = {
  id: string;
  title: string;
  description: string;
  icon: string;
  goal: number;
  progress: number;
  earned_at: string | null; // vide = pas encore gagné
};

// Mes badges et ma progression. C'est la base qui les donne, jamais l'app.
export async function fetchBadges(): Promise<Badge[]> {
  const { data, error } = await supabase.rpc('my_badges');
  // PGRST202 = la fonction n'existe pas encore dans la base (fichier 09d).
  if (error?.code === 'PGRST202') throw new Error('Les succès arrivent bientôt.');
  if (error) throw new Error('Impossible de charger tes succès.');
  // Il y a toujours des badges à montrer : une liste vide veut dire que la
  // limite d'appels est atteinte (fichier 09e).
  if (data.length === 0) throw new Error('Tu vas un peu vite. Réessaie dans un instant.');
  return data;
}
