-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9h : badges à paliers et date d'abandon
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 09c et 09g.
-- Ce fichier peut être lancé plusieurs fois sans risque. Lancé trop tôt, il
-- s'arrête sans rien changer.
-- L'ordre complet est dans supabase/README_ordre_de_lancement.md.
--
-- !!! APRÈS CE FICHIER, NE PLUS JAMAIS RELANCER : 09c, 09d et 09e. !!!
-- Il remplace leurs fonctions. Si tu en relances un par erreur, il s'arrête avec
-- un message d'erreur et ne change rien. N'essaie pas de « réparer » : ne fais rien.
--
-- Ce qu'il fait :
--   * chaque badge a des paliers (10, 50, 100 films, etc.) ;
--   * les badges déjà gagnés deviennent le premier palier, avec leur date ;
--   * deux nouveaux badges : « Classique » et « Fidèle » ;
--   * un badge en attente : « Explorateur » (il manque encore les genres) ;
--   * la base note la date du premier abandon d'un titre, et la garde.
--
-- Ce qu'il ne fait PAS :
--   * aucun badge ne donne d'XP, de points ou d'avantage dans un classement ;
--   * aucun badge gagné n'est repris ; l'ancienne table user_badges est gardée ;
--   * aucune notification n'est envoyée ;
--   * aucun SQL n'est rangé dans une table : un badge choisit une règle dans la
--     liste fermée de la partie 3, et rien d'autre.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.user_badges') is null or to_regclass('public.favorite_people') is null
     or not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'titles' and column_name = 'genre_ids') then
    raise exception 'Lance d''abord les fichiers 09c et 09g. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. La date d'abandon ----------
alter table public.watch_entries add column if not exists dropped_at timestamptz;

-- Titres abandonnés avant ce fichier : la dernière modification est la meilleure
-- date connue. On coupe un instant la mise à jour automatique de updated_at,
-- sinon l'ordre de « Ma liste » changerait.
alter table public.watch_entries disable trigger trg_watch_entries_updated;
update public.watch_entries set dropped_at = updated_at where status = 'dropped' and dropped_at is null;
alter table public.watch_entries enable trigger trg_watch_entries_updated;

-- Écrite par la base au premier abandon, puis jamais effacée ni changée.
-- L'app n'a pas le droit d'écrire cette colonne.
create or replace function public.watch_entries_keep_drop() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'dropped' and new.dropped_at is null then new.dropped_at := now(); end if;
  return new;
end $$;

drop trigger if exists trg_watch_entries_drop on public.watch_entries;
create trigger trg_watch_entries_drop before insert or update on public.watch_entries
  for each row execute function public.watch_entries_keep_drop();

-- ---------- 2. Les badges et leurs paliers ----------
-- La liste fermée des règles. Chacune est calculée dans la partie 3. Un badge
-- actif doit en avoir une. Ajouter une règle = un nouveau fichier SQL à relire.
alter table public.badges add column if not exists rule text;
alter table public.badges drop constraint if exists badges_rule_check;
alter table public.badges drop constraint if exists badges_active_rule_check;

insert into public.badges (id, title, description, icon, goal, sort_order, is_active) values
  ('classique',   'Classique',   'Regarde un film sorti il y a plus de 30 ans.',        'hourglass', 1, 10, false),
  ('fidele',      'Fidèle',      'Termine une série que tu avais abandonnée.',          'refresh',   1, 11, false),
  ('explorateur', 'Explorateur', 'Regarde au moins deux films dans plusieurs genres.',  'compass',   5, 12, false)
on conflict (id) do nothing;

update public.badges b set rule = v.rule, title = v.title, is_active = b.is_active or v.turn_on
from (values
  ('premier_titre',    'titres_ajoutes',    'Premier pas',      false),
  ('dix_films',        'films_vus',         'Cinéphile',        false),
  ('premiere_serie',   'series_terminees',  'Jusqu''au bout',   false),
  ('premiere_note',    'notes_donnees',     'Critique en herbe',false),
  ('premier_quiz',     'quiz_termines',     'À toi de jouer',   false),
  ('quiz_parfait',     'quiz_parfaits',     'Sans-faute',       false),
  ('serie_sept_jours', 'jours_affilee',     'Au rendez-vous',   false),
  ('acteur_favori',    'acteurs_favoris',   'Fan',              false),
  ('classique',        'films_classiques',  'Classique',        true),
  ('fidele',           'series_reprises',   'Fidèle',           true),
  ('explorateur',      'genres_explores',   'Explorateur',      false) -- à activer quand les anciens titres auront leurs genres
) as v(id, rule, title, turn_on)
where b.id = v.id and b.rule is null; -- un second lancement ne change rien

alter table public.badges add constraint badges_rule_check check (rule in (
  'titres_ajoutes', 'films_vus', 'series_terminees', 'notes_donnees', 'quiz_termines', 'quiz_parfaits',
  'jours_affilee', 'acteurs_favoris', 'films_classiques', 'series_reprises', 'genres_explores'));
alter table public.badges add constraint badges_active_rule_check check (not is_active or rule is not null);

create table if not exists public.badge_tiers (
  badge_id text not null references public.badges(id) on delete restrict,
  tier smallint not null check (tier between 1 and 20),
  goal integer not null check (goal >= 1),
  description text not null check (char_length(description) between 1 and 120),
  primary key (badge_id, tier),
  unique (badge_id, goal)
);

insert into public.badge_tiers (badge_id, tier, goal, description) values
  ('premier_titre',    1, 1,   'Ajoute un premier titre à ta liste.'),
  ('dix_films',        1, 10,  'Regarde 10 films.'),
  ('dix_films',        2, 50,  'Regarde 50 films.'),
  ('dix_films',        3, 100, 'Regarde 100 films.'),
  ('dix_films',        4, 250, 'Regarde 250 films.'),
  ('premiere_serie',   1, 1,   'Termine une première série.'),
  ('premiere_serie',   2, 5,   'Termine 5 séries.'),
  ('premiere_serie',   3, 20,  'Termine 20 séries.'),
  ('premiere_serie',   4, 50,  'Termine 50 séries.'),
  ('premiere_note',    1, 1,   'Donne une première note.'),
  ('premiere_note',    2, 25,  'Donne 25 notes.'),
  ('premiere_note',    3, 100, 'Donne 100 notes.'),
  ('premiere_note',    4, 500, 'Donne 500 notes.'),
  ('premier_quiz',     1, 1,   'Termine un premier quiz du jour.'),
  ('premier_quiz',     2, 7,   'Termine 7 quiz du jour.'),
  ('premier_quiz',     3, 30,  'Termine 30 quiz du jour.'),
  ('premier_quiz',     4, 100, 'Termine 100 quiz du jour.'),
  ('quiz_parfait',     1, 1,   'Réponds juste à toutes les questions d''un quiz.'),
  ('quiz_parfait',     2, 5,   'Réussis 5 quiz sans aucune faute.'),
  ('quiz_parfait',     3, 20,  'Réussis 20 quiz sans aucune faute.'),
  ('serie_sept_jours', 1, 7,   'Viens 7 jours d''affilée.'),
  ('serie_sept_jours', 2, 30,  'Viens 30 jours d''affilée.'),
  ('serie_sept_jours', 3, 100, 'Viens 100 jours d''affilée.'),
  ('acteur_favori',    1, 1,   'Ajoute un premier acteur à tes favoris.'),
  ('acteur_favori',    2, 5,   'Ajoute 5 acteurs à tes favoris.'),
  ('acteur_favori',    3, 20,  'Ajoute 20 acteurs à tes favoris.'),
  ('classique',        1, 1,   'Regarde un film sorti il y a plus de 30 ans.'),
  ('classique',        2, 10,  'Regarde 10 films sortis il y a plus de 30 ans.'),
  ('classique',        3, 25,  'Regarde 25 films sortis il y a plus de 30 ans.'),
  ('classique',        4, 50,  'Regarde 50 films sortis il y a plus de 30 ans.'),
  ('fidele',           1, 1,   'Termine une série que tu avais abandonnée.'),
  ('fidele',           2, 3,   'Termine 3 séries que tu avais abandonnées.'),
  ('fidele',           3, 10,  'Termine 10 séries que tu avais abandonnées.'),
  ('explorateur',      1, 5,   'Regarde au moins 2 films dans 5 genres.'),
  ('explorateur',      2, 10,  'Regarde au moins 2 films dans 10 genres.'),
  ('explorateur',      3, 15,  'Regarde au moins 2 films dans 15 genres.')
on conflict (badge_id, tier) do nothing;

create table if not exists public.user_badge_tiers (
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_id text not null,
  tier smallint not null,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_id, tier), -- un palier ne se gagne qu'une fois
  foreign key (badge_id, tier) references public.badge_tiers (badge_id, tier) on delete restrict
);

-- Les badges déjà gagnés deviennent le palier 1, avec leur vraie date.
insert into public.user_badge_tiers (user_id, badge_id, tier, earned_at)
select u.user_id, u.badge_id, 1, u.earned_at
from public.user_badges u join public.badge_tiers t on t.badge_id = u.badge_id and t.tier = 1
on conflict (user_id, badge_id, tier) do nothing;

-- ---------- 3. Les règles (interdit à l'app) ----------
-- Une ligne par règle : où en est cette personne ? Les titres venant d'une
-- action groupée ne comptent pas, comme dans le 09d.
create or replace function public.badge_counts(p_user uuid)
returns table (rule text, progress integer)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select w.title_id, w.status, w.dropped_at, t.external_id, t.release_date, t.genre_ids
    from public.watch_entries w join public.titles t on t.id = w.title_id
    where w.user_id = p_user and w.bulk_status is distinct from w.status
  ), films as (
    -- Un film pas encore sorti ne compte pas (un jour de marge pour les fuseaux).
    select * from mine
    where status = 'completed' and external_id like 'movie:%'
      and (release_date is null or release_date <= (now() at time zone 'utc')::date + 1)
  ), series as (
    -- Série terminée = déclarée terminée, avec au moins un épisode vu, et aucun
    -- épisode déjà diffusé et connu de la base oublié (hors épisodes spéciaux).
    select m.*,
           (select max(x.created_at) from public.episodes e
            join public.episode_entries x on x.episode_id = e.id and x.user_id = p_user
            where e.title_id = m.title_id and e.season_number > 0) as last_seen_at
    from mine m
    where m.status = 'completed' and m.external_id like 'tv:%'
      and not exists (
        select 1 from public.episodes e
        where e.title_id = m.title_id and e.season_number > 0
          and e.air_date <= (now() at time zone 'utc')::date
          and not exists (select 1 from public.episode_entries x where x.episode_id = e.id and x.user_id = p_user))
  ), quiz as (
    select t.correct_count,
           (select count(*) from public.arena_answers a where a.attempt_id = t.id) as total
    from public.arena_attempts t join public.arena_challenges c on c.id = t.challenge_id
    where t.user_id = p_user and t.mode = 'classe' and t.finished_at is not null
      and c.scope = 'commun' and c.format = 'quiz'
  )
  select 'titres_ajoutes', (select count(*) from mine)::integer
  union all
  select 'films_vus', (select count(*) from films)::integer
  union all
  select 'films_classiques', (
    select count(*) from films where release_date < (now() at time zone 'utc')::date - interval '30 years')::integer
  union all
  -- Un genre compte à partir de deux films vus.
  select 'genres_explores', (
    select count(*) from (
      select g from films cross join unnest(films.genre_ids) as g group by g having count(*) >= 2) as genres)::integer
  union all
  select 'series_terminees', (select count(*) from series where last_seen_at is not null)::integer
  union all
  -- Il faut un épisode vu au moins 7 jours après l'abandon : abandonner puis
  -- reprendre tout de suite ne donne rien.
  select 'series_reprises', (select count(*) from series where last_seen_at >= dropped_at + interval '7 days')::integer
  union all
  -- Une note est toujours donnée à la main : elle compte même sur un titre groupé.
  select 'notes_donnees', (
    (select count(*) from public.watch_entries where user_id = p_user and rating is not null)
    + (select count(*) from public.episode_entries where user_id = p_user and rating is not null))::integer
  union all
  select 'quiz_termines', (select count(*) from quiz)::integer
  union all
  -- Au moins 10 questions, toutes justes : un ancien quiz à 5 questions ne compte pas.
  select 'quiz_parfaits', (select count(*) from quiz where total >= 10 and correct_count = total)::integer
  union all
  select 'jours_affilee', coalesce((select longest_streak from public.user_stats where user_id = p_user), 0)::integer
  union all
  select 'acteurs_favoris', (select count(*) from public.favorite_people where user_id = p_user)::integer;
$$;

-- ---------- 4. Donner les paliers mérités (interdit à l'app) ----------
create or replace function public.award_badge_tiers(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.user_badge_tiers (user_id, badge_id, tier)
  select p_user, t.badge_id, t.tier
  from public.badge_counts(p_user) c
  join public.badges b on b.rule = c.rule and b.is_active
  join public.badge_tiers t on t.badge_id = b.id and t.goal <= c.progress
  on conflict (user_id, badge_id, tier) do nothing;
$$;

-- Lancé tout seul par la base après un suivi, une note, une visite, un quiz ou
-- un acteur favori. Même principe que dans le 09d.
create or replace function public.badge_tiers_after_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  -- Cocher une saison modifie aussi la liste : on ne calcule qu'une fois.
  if me is null or pg_trigger_depth() > 1 then return null; end if;
  begin
    perform public.award_badge_tiers(me);
  exception when others then
    -- Un souci de badge ne doit jamais empêcher de noter un film ou de jouer.
    raise warning 'badges : %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists trg_watch_entries_badges on public.watch_entries;
create trigger trg_watch_entries_badges after insert or update on public.watch_entries
  for each statement execute function public.badge_tiers_after_change();
drop trigger if exists trg_episode_entries_badges on public.episode_entries;
create trigger trg_episode_entries_badges after insert or update on public.episode_entries
  for each statement execute function public.badge_tiers_after_change();
drop trigger if exists trg_user_stats_badges on public.user_stats;
create trigger trg_user_stats_badges after update of longest_streak on public.user_stats
  for each statement execute function public.badge_tiers_after_change();
drop trigger if exists trg_arena_attempts_badges on public.arena_attempts;
create trigger trg_arena_attempts_badges after update of finished_at on public.arena_attempts
  for each statement execute function public.badge_tiers_after_change();
drop trigger if exists trg_favorite_people_badges on public.favorite_people;
create trigger trg_favorite_people_badges after insert on public.favorite_people
  for each statement execute function public.badge_tiers_after_change();

-- Les anciennes fonctions partent. Sans elles, les 09c, 09d et 09e s'arrêtent
-- d'eux-mêmes s'ils sont relancés par erreur.
drop function if exists public.my_badges();
drop function if exists public.badges_after_change();
drop function if exists public.award_badges(uuid);
drop function if exists public.badge_progress(uuid);

-- ---------- 5. L'écran « Succès » ----------
-- Seule fonction ouverte à l'app. Elle ne parle que de la personne connectée.
-- Une ligne par badge : les paliers gagnés et le PROCHAIN palier, jamais les
-- suivants. "goal" est vide quand tous les paliers sont gagnés.
-- 20 appels par minute, comme dans le 09e ; au-delà, une liste vide.
create or replace function public.my_badge_tiers()
returns table (id text, title text, icon text, description text, progress integer, goal integer, earned jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  recent integer;
begin
  if me is null then return; end if;

  perform pg_advisory_xact_lock(hashtextextended(me::text || 'badges', 0));
  delete from public.rate_events r where r.id in (
    select old.id from public.rate_events old
    where old.created_at < now() - interval '1 hour'
    order by old.created_at limit 100
    for update skip locked
  );
  insert into public.rate_events (user_id, kind, created_at) values (me, 'badges', clock_timestamp());
  select count(*) into recent from public.rate_events r
  where r.user_id = me and r.kind = 'badges' and r.created_at > clock_timestamp() - interval '1 minute';
  if recent > 20 then return; end if;

  perform public.award_badge_tiers(me); -- rattrape un palier manqué
  return query
    select b.id, b.title, b.icon, coalesce(next.description, won.description),
           -- La barre ne descend jamais sous un palier gagné, même si on retire un film.
           least(greatest(coalesce(c.progress, 0), coalesce(won.goal, 0)), coalesce(next.goal, won.goal)),
           next.goal, coalesce(won.list, '[]'::jsonb)
    from public.badges b
    left join public.badge_counts(me) c on c.rule = b.rule
    left join lateral (
      select max(t.goal) as goal, (array_agg(t.description order by t.tier desc))[1] as description,
             jsonb_agg(jsonb_build_object('goal', t.goal, 'earned_at', u.earned_at) order by t.tier) as list
      from public.user_badge_tiers u join public.badge_tiers t on t.badge_id = u.badge_id and t.tier = u.tier
      where u.user_id = me and u.badge_id = b.id
    ) won on true
    left join lateral (
      select t.goal, t.description from public.badge_tiers t
      where t.badge_id = b.id and b.is_active and t.goal > coalesce(won.goal, 0)
      order by t.goal limit 1
    ) next on true
    where next.goal is not null or won.goal is not null -- un palier gagné reste affiché
    order by b.sort_order;
end $$;

-- ---------- 6. Sécurité par ligne (RLS) et droits ----------
alter table public.badge_tiers      enable row level security; -- aucune règle : fermée à l'app
alter table public.user_badge_tiers enable row level security;

-- Je lis mes paliers. Les autres ne les lisent que si je l'ai choisi (réglage
-- show_badges, coupé par défaut), jamais en cas de blocage ou de profil privé non suivi.
drop policy if exists user_badge_tiers_select on public.user_badge_tiers;
create policy user_badge_tiers_select on public.user_badge_tiers for select to authenticated
  using (
    user_id = (select auth.uid())
    or (exists (select 1 from public.profiles p where p.id = user_id and p.show_badges)
        and public.can_see_content(user_id, 'public'))
  );

revoke all on public.badge_tiers, public.user_badge_tiers, public.user_badges from public, anon, authenticated;
grant select on public.user_badge_tiers to authenticated;

revoke execute on function public.watch_entries_keep_drop(), public.badge_counts(uuid), public.award_badge_tiers(uuid),
  public.badge_tiers_after_change(), public.my_badge_tiers() from public, anon, authenticated;
grant execute on function public.my_badge_tiers() to authenticated;

-- ---------- 7. Les paliers déjà mérités ----------
select count(public.award_badge_tiers(id)::text) as comptes_verifies from auth.users;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les dix lignes.
-- =====================================================================
with internal(name) as (
  values ('public.badge_counts(uuid)'), ('public.award_badge_tiers(uuid)'),
         ('public.badge_tiers_after_change()'), ('public.watch_entries_keep_drop()')
), roles(name) as (values ('anon'), ('authenticated'))
select '01. Chaque badge actif a une règle et un premier palier' as controle,
       case when (select count(*) >= 10 and bool_and(b.rule is not null
                    and exists (select 1 from public.badge_tiers t where t.badge_id = b.id and t.tier = 1))
                  from public.badges b where b.is_active)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '02. Les paliers montent toujours',
       case when not exists (
              select 1 from public.badge_tiers a join public.badge_tiers b
                on b.badge_id = a.badge_id and b.tier > a.tier and b.goal <= a.goal)
            then 'OK' else 'PROBLÈME' end
union all
select '03. Chaque règle de la liste est bien calculée',
       case when not exists (
              select 1 from public.badges b
              where b.rule is not null
                and b.rule not in (select c.rule from public.badge_counts('00000000-0000-0000-0000-000000000000') c))
            then 'OK' else 'PROBLÈME' end
union all
select '04. Aucun badge gagné n''est perdu',
       case when not exists (
              select 1 from public.user_badges u
              where not exists (select 1 from public.user_badge_tiers t
                                where t.user_id = u.user_id and t.badge_id = u.badge_id and t.tier = 1))
            then 'OK' else 'PROBLÈME' end
union all
select '05. La RLS est activée sur les deux nouvelles tables',
       case when (select bool_and(relrowsecurity) from pg_class
                  where oid in ('public.badge_tiers'::regclass, 'public.user_badge_tiers'::regclass))
            then 'OK' else 'PROBLÈME' end
union all
select '06. L''app ne peut écrire ni un badge, ni un palier',
       case when not exists (
              select 1 from roles r
              cross join (values ('public.badges'), ('public.badge_tiers'), ('public.user_badge_tiers'), ('public.user_badges')) as t(name)
              cross join (values ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name in ('insert', 'update') and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '07. L''app ne peut écrire ni la date d''abandon, ni la marque des actions groupées',
       case when not exists (
              select 1 from roles r cross join (values ('insert'), ('update')) as d(name)
              cross join (values ('dropped_at'), ('bulk_status')) as c(name)
              where has_column_privilege(r.name, 'public.watch_entries', c.name, d.name))
            then 'OK' else 'PROBLÈME' end
union all
select '08. Les fonctions internes sont interdites à l''app',
       case when not exists (
              select 1 from internal f cross join roles r where has_function_privilege(r.name, f.name, 'execute'))
             and has_function_privilege('authenticated', 'public.my_badge_tiers()', 'execute')
             and not has_function_privilege('anon', 'public.my_badge_tiers()', 'execute')
            then 'OK' else 'PROBLÈME' end
union all
select '09. Toutes les fonctions ont un search_path fixe',
       case when (select bool_and(coalesce(proconfig::text like '%search_path=%', false)) from pg_proc
                  where oid in (select name::regprocedure from internal union all select 'public.my_badge_tiers()'::regprocedure))
            then 'OK' else 'PROBLÈME' end
union all
select '10. Les six déclencheurs sont actifs, et les anciennes fonctions sont parties',
       case when (select count(*) = 6 from pg_trigger
                  where tgfoid in ('public.badge_tiers_after_change()'::regprocedure, 'public.watch_entries_keep_drop()'::regprocedure)
                    and tgenabled <> 'D')
             and (select tgenabled <> 'D' from pg_trigger where tgname = 'trg_watch_entries_updated')
             and to_regprocedure('public.my_badges()') is null and to_regprocedure('public.badges_after_change()') is null
            then 'OK' else 'PROBLÈME' end
order by controle;
