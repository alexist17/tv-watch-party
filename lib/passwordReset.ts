import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';

export const CODE_RULE = /^[0-9]{6}$/;
export const MIN_PASSWORD = 8;
export const RESEND_SECONDS = 60; // Supabase n'envoie pas plus d'un e-mail par minute à une même personne

const OFFLINE = 'Connexion impossible. Vérifie ton réseau et réessaie.';

// Ne dit JAMAIS si le compte existe. Supabase ne signale une limite ou une panne
// d'envoi que si le compte existe : l'app se tait donc aussi dans ces cas-là.
export async function requestCode(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error && !error.status) throw new Error(OFFLINE); // le téléphone n'a pas joint le serveur
}

export type Reset = { client: SupabaseClient; verified: boolean };

// Un client à part, gardé seulement en mémoire : vérifier le code ne connecte pas
// l'app tant que le nouveau mot de passe n'est pas enregistré.
export function newReset(): Reset {
  const client = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL!, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'mot-de-passe-oublie' },
  });
  return { client, verified: false };
}

// Le code ne sert qu'une fois : s'il est déjà vérifié et que seul le mot de passe
// est refusé, on réessaie sans redemander un code.
export async function changePassword(reset: Reset, email: string, code: string, password: string) {
  const { auth } = reset.client;
  if (!reset.verified) {
    const { error } = await auth.verifyOtp({ email, token: code, type: 'recovery' });
    if (error && !error.status) throw new Error(OFFLINE);
    if (error?.status === 429) throw new Error('Trop d’essais. Attends quelques minutes.');
    if (error) throw new Error('Ce code est faux ou n’est plus valable. Vérifie-le ou demande un nouveau code.');
    reset.verified = true;
  }

  const { error } = await auth.updateUser({ password });
  if (error?.code === 'same_password') throw new Error('Choisis un mot de passe différent de l’ancien.');
  if (error?.code === 'weak_password') throw new Error('Ce mot de passe est trop facile à deviner. Choisis-en un autre.');
  if (error) throw new Error(error.status ? 'Changement impossible. Demande un nouveau code.' : OFFLINE);

  await auth.signOut({ scope: 'global' }); // déconnecte tous les autres appareils
  const signIn = await supabase.auth.signInWithPassword({ email, password });
  return !signIn.error; // faux : le mot de passe est changé, il reste à se connecter
}
