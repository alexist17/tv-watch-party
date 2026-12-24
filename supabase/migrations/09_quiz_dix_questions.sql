-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9 : le quiz du jour passe à 10 questions
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 08.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- AVANT de le lancer : valide au moins 10 questions. Dès le prochain tirage,
-- il en faut 10 validées au total. Avec moins de 10, il n'y aura pas de quiz.
--
-- Ce qu'il fait :
--   * le quiz passe de 5 à 10 questions, à partir du prochain tirage ;
--   * la pause avant de revoir une question devient un réglage : 7 jours ;
--   * s'il manque des questions fraîches, il complète avec les questions
--     validées utilisées il y a le plus longtemps.
--
-- Ce qu'il ne fait PAS :
--   * il ne change aucun défi déjà tiré : celui d'aujourd'hui garde ses 5
--     questions, et les parties déjà jouées gardent leur score et leur XP ;
--   * il n'ajoute et ne valide aucune question.
--
-- Ne plus relancer le fichier 08 après celui-ci : il remettrait l'ancien
-- tirage (pause fixe de 30 jours, sans complément).
-- =====================================================================

begin;

-- ---------- 1. Les réglages ----------
-- Pour les changer plus tard : Table Editor > arena_formats, ligne "quiz".
--   daily_rounds = nombre de questions par jour
--   repeat_days  = nombre de jours avant de pouvoir revoir une question
alter table public.arena_formats
  add column if not exists repeat_days smallint not null default 7 check (repeat_days between 0 and 365);

update public.arena_formats set daily_rounds = 10 where id = 'quiz' and daily_rounds = 5;

-- ---------- 2. Le tirage des questions (interdit à l'app) ----------
-- Seules les questions VALIDÉES sont utilisées, dans cet ordre :
--   1. celles qui respectent la pause : d'abord les jamais vues, puis au hasard ;
--   2. seulement s'il en manque : les autres, de la plus ancienne à la plus récente.
-- Une question ne sort jamais deux fois dans le même défi. S'il n'y a pas assez
-- de questions validées au total, renvoie false : le moteur essaie un autre
-- jeu, puis répond "no_challenge".
create or replace function public.arena_quiz_draw(p_challenge uuid, p_set integer, p_rounds integer, p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  pause integer;
  chosen uuid[];
begin
  select repeat_days into pause from public.arena_formats where id = 'quiz';

  select array_agg(picked.id) into chosen from (
    select q.id
    from public.quiz_questions q
    left join public.themes t on t.id = q.theme_id
    left join lateral (
      select max(c.day) as last_day
      from public.arena_rounds r join public.arena_challenges c on c.id = r.challenge_id
      where r.question_id = q.id and c.scope = 'commun'
    ) used on true
    cross join lateral (
      select used.last_day is null or used.last_day <= p_day - pause as is_fresh
    ) state
    where q.status = 'validée'
      and q.game_type = 'quiz' and q.format = 'choix_multiple' and q.locale = 'fr'
      -- Le défi commun n'utilise jamais un thème privé ou créé par un joueur.
      and (q.theme_id is null or (t.visibility = 'officiel' and t.is_active))
    order by state.is_fresh desc,
             (used.last_day is null) desc,
             case when not state.is_fresh then used.last_day end,
             gen_random_uuid()
    limit p_rounds
  ) picked;

  if coalesce(cardinality(chosen), 0) < p_rounds then return false; end if;
  -- Ordre mélangé : les questions reprises ne sont pas toujours à la fin.
  insert into public.arena_rounds (challenge_id, set_no, position, question_id)
  select p_challenge, p_set, row_number() over (order by gen_random_uuid()), c.id from unnest(chosen) as c(id);
  return true;
end $$;

-- ---------- 3. Droits : inchangés, toujours fermés à l'app ----------
revoke all on public.arena_formats from public, anon, authenticated;
revoke execute on function public.arena_quiz_draw(uuid, integer, integer, date) from public, anon, authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les huit lignes. La ligne 8 affiche "ATTENTION" s'il te
-- reste des questions à valider : ce n'est pas une erreur du fichier.
-- =====================================================================
with quiz as (
  select * from public.arena_formats where id = 'quiz'
), usable as (
  select count(*) as n from public.quiz_questions q left join public.themes t on t.id = q.theme_id
  where q.status = 'validée' and q.game_type = 'quiz' and q.format = 'choix_multiple' and q.locale = 'fr'
    and (q.theme_id is null or (t.visibility = 'officiel' and t.is_active))
)
select '1. Le quiz a 10 questions par jour et une pause de 7 jours' as controle,
       case when (select daily_rounds = 10 and repeat_days = 7 from quiz) then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Une partie parfaite vaut 1000 points, à 5 comme à 10 questions',
       case when 5 * public.arena_points(1, 0, 20, 5) = 1000 and 10 * public.arena_points(1, 0, 20, 10) = 1000
            then 'OK' else 'PROBLÈME' end
union all
select '3. Une bonne réponse de plus vaut toujours mieux que la vitesse',
       case when 10 * public.arena_points(1, 20000, 20, 10) > 9 * public.arena_points(1, 0, 20, 10)
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les parties déjà jouées ont toujours le bon score',
       case when not exists (
              select 1 from public.arena_attempts t
              where t.score <> (select coalesce(sum(a.points), 0) from public.arena_answers a where a.attempt_id = t.id))
            then 'OK' else 'PROBLÈME' end
union all
select '5. Les réglages restent protégés par la RLS et fermés à l''app',
       case when (select relrowsecurity from pg_class where oid = 'public.arena_formats'::regclass)
             and not exists (select 1 from pg_policy where polrelid = 'public.arena_formats'::regclass)
             and not exists (
              select 1 from (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, 'public.arena_formats', d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, 'public.arena_formats', d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '6. Le tirage est interdit à l''app, avec un search_path fixe',
       case when (select not has_function_privilege('authenticated', oid, 'execute')
                     and not has_function_privilege('anon', oid, 'execute')
                     and coalesce(proconfig::text like '%search_path=%', false)
                  from pg_proc where oid = 'public.arena_quiz_draw(uuid,integer,integer,date)'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '7. Personne ne dépasse 30 XP de défi par jour',
       case when not exists (select 1 from public.arena_daily_xp where xp > 30) then 'OK' else 'PROBLÈME' end
union all
select '8. Il y a assez de questions validées pour demain',
       case when u.n >= q.daily_rounds then 'OK'
            else 'ATTENTION : ' || u.n || ' validée(s), il en faut ' || q.daily_rounds end
from usable u, quiz q
order by controle;
