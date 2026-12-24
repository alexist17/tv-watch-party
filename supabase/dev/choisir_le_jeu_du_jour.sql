-- =====================================================================
-- TV WATCH PARTY - Choisir le jeu du jour (TEST SEULEMENT)
-- À coller dans Supabase > SQL Editor > New query, APRÈS le fichier 10.
--
-- Pour essayer un nouveau jeu sans attendre demain. À utiliser seulement tant
-- que tu n'as que tes comptes de test.
--
-- ATTENTION : remplace le défi d'aujourd'hui (heure UTC) pour TOUT LE MONDE et
-- efface les parties du jour de TOUS les joueurs. Les autres jours, l'XP déjà
-- gagné et les questions ne changent pas. Le plafond de 30 XP par jour reste :
-- si tu l'as déjà atteint, voir "+0 XP" est normal.
--
-- Écris le jeu voulu à la place de CHOISIS : quiz, frise ou lequel.
-- S'il n'y a pas assez de contenu validé, un message te le dit et rien ne change.
-- =====================================================================

do $$
declare
  jeu text := 'CHOISIS';
  aujourdhui date := (now() at time zone 'utc')::date;
  manches integer;
  nouveau uuid;
  pret boolean;
begin
  select daily_rounds into manches from public.arena_formats where id = jeu;
  if not found then raise exception 'Écris quiz, frise ou lequel à la place de CHOISIS. Rien n''a changé.'; end if;

  delete from public.arena_challenges where scope = 'commun' and day = aujourdhui and locale = 'fr';
  insert into public.arena_challenges (day, format) values (aujourdhui, jeu) returning id into nouveau;
  execute format('select public.%I($1, 1, $2, $3)', 'arena_' || jeu || '_draw') into pret using nouveau, manches, aujourdhui;
  if not pret then raise exception 'Pas assez de contenu validé pour ce jeu. Rien n''a changé.'; end if;
end $$;

-- Attendu : une ligne, avec la date du jour et le jeu choisi.
select day as jour, format as jeu from public.arena_challenges
where scope = 'commun' and day = (now() at time zone 'utc')::date;
