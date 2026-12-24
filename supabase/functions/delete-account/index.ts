// =====================================================================
// Fonction serveur "delete-account" : supprimer mon compte, pour toujours.
//
// Demande acceptée (méthode POST) : { "password": "..." }
//
// 1. Qui ? Uniquement la personne du jeton de connexion vérifié. Un identifiant
//    ou un e-mail envoyé par l'app n'est jamais lu.
// 2. Pas plus de 5 essais par heure (fichier SQL 09i). Si le compteur ne répond
//    pas, la demande est refusée.
// 3. Le mot de passe est vérifié maintenant, même si la personne est déjà connectée :
//    un téléphone laissé ouvert ne suffit pas pour supprimer un compte.
// 4. Le compte est effacé, et la base efface tout ce qui est lié à lui.
//
// Le mot de passe n'est ni enregistré, ni écrit dans les journaux.
// À déployer avec « Verify JWT » activé.
// =====================================================================

import { withSupabase } from 'npm:@supabase/server@1';
import { createContextClient } from 'npm:@supabase/server@1/core';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const MAX_PASSWORD_LENGTH = 200;
const UNAVAILABLE = 'La suppression est momentanément indisponible. Ton compte n’a pas été supprimé.';

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

export default {
  // auth: 'user' = seules les personnes connectées peuvent appeler la fonction.
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'Méthode non autorisée.');
    const userId = ctx.userClaims?.id;
    if (!userId) return fail(401, 'Connexion nécessaire.');

    const body = await req.json().catch(() => null);
    const password: unknown = body?.password; // le seul champ lu
    if (typeof password !== 'string' || password.length < 1 || password.length > MAX_PASSWORD_LENGTH) {
      return fail(400, 'Écris ton mot de passe.');
    }

    try {
      const admin = ctx.supabaseAdmin as unknown as SupabaseClient;
      const allowed = await admin.rpc('account_delete_allow', { p_user: userId });
      if (allowed.error) throw new Error(`compteur, ${allowed.error.code}`);
      if (allowed.data !== true) return fail(429, 'Trop d’essais. Réessaie dans une heure.');

      // L'adresse vient du compte lui-même, pas de l'app.
      const account = await admin.auth.admin.getUserById(userId);
      const email = account.data.user?.email;
      if (account.error || !email) throw new Error(`compte illisible, ${account.error?.code}`);

      // Un client à part, avec les droits d'un visiteur : "admin" ne doit jamais
      // se connecter à la place de quelqu'un.
      const visitor = createContextClient() as unknown as SupabaseClient;
      const signIn = await visitor.auth.signInWithPassword({ email, password });
      if (signIn.error?.code === 'invalid_credentials') return fail(403, 'Mot de passe incorrect.');
      if (signIn.error) throw new Error(`mot de passe non vérifié, ${signIn.error.code}`);
      if (signIn.data.user?.id !== userId) throw new Error('le compte vérifié n’est pas le bon');

      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error) throw new Error(`suppression refusée, ${deleted.error.code}`);
      return Response.json({ deleted: true });
    } catch (error) {
      // Le détail reste dans les journaux du serveur, sans mot de passe ni e-mail.
      console.error('Erreur suppression :', error instanceof Error ? error.message : error);
      return fail(503, UNAVAILABLE);
    }
  }),
};
