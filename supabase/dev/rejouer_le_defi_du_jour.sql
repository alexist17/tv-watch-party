-- =====================================================================
-- TV WATCH PARTY - Rejouer le défi du jour (TEST SEULEMENT)
-- À coller dans Supabase > SQL Editor > New query, APRÈS le fichier 08.
--
-- Réservé à tes comptes de test. Ce n'est pas une migration : ne jamais en
-- faire une fonction que l'app pourrait appeler.
--
-- Efface uniquement, pour UN pseudo et pour le jour en cours (heure UTC) :
--   * sa partie du défi commun (arena_attempts, et ses réponses avec) ;
--   * son compteur d'XP de défi du jour (arena_daily_xp).
--
-- L'XP déjà gagné reste dans son total : rejouer en ajoute encore.
-- Ne relance pas le fichier 08 ensuite si tu as joué à l'ancien quiz
-- aujourd'hui : il recopierait cette partie.
--
-- Remplace TON_PSEUDO par ton pseudo, en minuscules. Sinon, rien n'est effacé.
-- Pour retrouver ton pseudo : select username from public.profiles;
-- =====================================================================

with moi as (
  select id from public.profiles where username = 'TON_PSEUDO'
), parties as (
  delete from public.arena_attempts t
  using public.arena_challenges c, moi
  where c.id = t.challenge_id and t.user_id = moi.id
    and c.scope = 'commun' and c.day = (now() at time zone 'utc')::date
  returning t.id
), compteur as (
  delete from public.arena_daily_xp x
  using moi
  where x.user_id = moi.id and x.day = (now() at time zone 'utc')::date
  returning x.user_id
)
-- Attendu : 1, 1, 1. "compte_trouve = 0" veut dire que le pseudo est faux.
select (select count(*) from moi) as compte_trouve,
       (select count(*) from parties) as parties_effacees,
       (select count(*) from compteur) as compteurs_effaces;
