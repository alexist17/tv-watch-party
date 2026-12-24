import { FunctionsHttpError } from '@supabase/supabase-js';
import { writeSearches } from './recentSearches';
import { supabase } from './supabase';

export type Account = {
  ready: boolean; // faux tant que le fichier SQL 09i n'est pas lancé : les boutons du compte restent cachés
  username: string;
  chosen: boolean; // faux = j'ai encore le pseudo automatique
  canChangeAt: string | null; // vide = je peux le changer maintenant
};

export const USERNAME_RULE = /^[A-Za-z0-9_-]{3,20}$/; // même règle que dans la base

export async function fetchAccount(userId: string): Promise<Account> {
  const { data } = await supabase.rpc('my_account');
  if (data?.status === 'ok') {
    return { ready: true, username: data.username, chosen: data.chosen, canChangeAt: data.can_change_at };
  }
  const found = await supabase.from('profiles').select('username').eq('id', userId).maybeSingle();
  return { ready: false, username: found.data?.username ?? '', chosen: true, canChangeAt: null };
}

const REFUSALS: Record<string, string> = {
  invalid: 'Il faut 3 à 20 caractères : lettres sans accent, chiffres, _ ou -.',
  forbidden: 'Ce pseudo n’est pas autorisé. Choisis-en un autre.',
  taken: 'Ce pseudo n’est pas disponible. Choisis-en un autre.',
  too_soon: 'Tu peux changer de pseudo une fois tous les 30 jours.',
  too_fast: 'Tu as fait beaucoup d’essais. Réessaie dans une heure.',
  not_authenticated: 'Ta session a expiré. Reconnecte-toi.',
};

export async function saveUsername(username: string) {
  const { data } = await supabase.rpc('set_username', { p_username: username });
  if (data?.status === 'ok') return;
  throw new Error(REFUSALS[data?.status] ?? 'Enregistrement impossible. Vérifie ta connexion et réessaie.');
}

// Le serveur sait qui je suis grâce à ma connexion : on n'envoie que le mot de passe.
export async function deleteAccount(userId: string, password: string) {
  const { data, error } = await supabase.functions.invoke('delete-account', { body: { password } });
  if (!data?.deleted) {
    const details = error instanceof FunctionsHttpError ? await (error.context as Response).json().catch(() => null) : null;
    throw new Error(typeof details?.error === 'string' ? details.error : 'Suppression impossible. Vérifie ta connexion et réessaie.');
  }
  writeSearches(userId, []); // l'historique de recherche gardé sur ce téléphone
  await supabase.auth.signOut({ scope: 'local' });
}
