-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9d : les badges (écran « Succès »)
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 09. Il ne dépend ni du 09b ni du 09c.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- Ce qu'il fait :
--   * il crée la liste des badges et celle des badges gagnés ;
--   * la base donne un badge toute seule, dès que la condition est remplie ;
--   * il donne tout de suite les badges déjà mérités avant ce fichier ;
--   * il ajoute le réglage « montrer mes badges », coupé par défaut.
--
-- Ce qu'il ne fait PAS :
--   * aucun badge ne donne d'XP, de points ou d'avantage dans un classement ;
--   * aucun badge gagné n'est repris, même si tu retires un film ensuite ;
--   * aucune notification n'est envoyée.
-- =====================================================================

begin;

-- ---------- 1. La liste des badges ----------
-- is_active = false : le badge est caché, car sa fonction n'existe pas encore.
create table if not exists public.badges (
  id text primary key check (id ~ '^[a-z0-9_]{3,40}$'),
  title text not null check (char_length(title) between 1 and 40),
  description text not null check (char_length(description) between 1 and 120),
  icon text not null,                         -- nom d'une icône Ionicons
  goal smallint not null check (goal >= 1),   -- objectif : 10 pour « 10 films vus »
  sort_order smallint not null,
  is_active boolean not null default true
);

insert into public.badges (id, title, description, icon, goal, sort_order, is_active) values
  ('premier_titre',   'Premier pas',      'Ajoute un premier titre à ta liste.',           'bookmark',        1,  1, true),
  ('dix_films',       'Cinéphile',        'Regarde 10 films.',                             'film',            10, 2, true),
  ('premiere_serie',  'Jusqu''au bout',   'Termine une première série.',                   'tv',              1,  3, true),
  ('premiere_note',   'Critique en herbe','Donne une première note.',                      'star',            1,  4, true),
  ('premier_quiz',    'À toi de jouer',   'Termine un premier quiz du jour.',              'game-controller', 1,  5, true),
  ('quiz_parfait',    'Sans-faute',       'Réponds juste aux 10 questions d''un quiz.',    'trophy',          10, 6, true),
  ('serie_sept_jours','Une semaine',      'Viens 7 jours d''affilée.',                     'flame',           7,  7, true),
  ('acteur_favori',   'Fan',              'Ajoute un premier acteur à tes favoris.',       'heart',           1,  8, false),
  ('premier_defi',    'Défi relevé',      'Relève un premier défi lancé par un ami.',      'people',          1,  9, false)
on conflict (id) do nothing;

-- ---------- 2. Les badges gagnés ----------
create table if not exists public.user_badges (
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_id text not null references public.badges(id) on delete restrict,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_id) -- un badge ne se gagne qu'une fois
);

-- ---------- 3. Les réglages et les actions groupées ----------
-- Montrer mes badges aux autres : non, sauf si je le choisis.
alter table public.profiles add column if not exists show_badges boolean not null default false;

-- Rempli seulement par le serveur, pour « Tout ajouter à ma wishlist » et
-- « Marquer comme vus » (fichier 09c). Tant que le statut du titre vient d'une
-- action groupée, ce titre ne compte pas. S'il change ensuite à la main, il compte.
alter table public.watch_entries add column if not exists bulk_status text
  check (bulk_status in ('watchlist', 'watching', 'completed', 'dropped'));

-- ---------- 4. Où en est cette personne ? (interdit à l'app) ----------
create or replace function public.badge_progress(p_user uuid)
returns table (badge_id text, progress integer)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select w.title_id, w.status, w.rating, t.external_id, t.release_date
    from public.watch_entries w join public.titles t on t.id = w.title_id
    where w.user_id = p_user and w.bulk_status is distinct from w.status
  ), quiz as (
    select t.correct_count,
           (select count(*) from public.arena_answers a where a.attempt_id = t.id) as total
    from public.arena_attempts t join public.arena_challenges c on c.id = t.challenge_id
    where t.user_id = p_user and t.mode = 'classe' and t.finished_at is not null
      and c.scope = 'commun' and c.format = 'quiz'
  )
  select 'premier_titre', (select count(*) from mine)::integer
  union all
  select 'dix_films', (
    select count(*) from mine
    where status = 'completed' and external_id like 'movie:%'
      -- Un film pas encore sorti ne compte pas (un jour de marge pour les fuseaux).
      and (release_date is null or release_date <= (now() at time zone 'utc')::date + 1))::integer
  union all
  -- Série terminée = déclarée terminée, avec au moins un épisode vu, et aucun
  -- épisode déjà diffusé et connu de la base oublié (hors épisodes spéciaux).
  select 'premiere_serie', (
    select count(*) from mine m
    where m.status = 'completed' and m.external_id like 'tv:%'
      and exists (
        select 1 from public.episodes e
        join public.episode_entries x on x.episode_id = e.id and x.user_id = p_user
        where e.title_id = m.title_id and e.season_number > 0)
      and not exists (
        select 1 from public.episodes e
        where e.title_id = m.title_id and e.season_number > 0
          and e.air_date <= (now() at time zone 'utc')::date
          and not exists (select 1 from public.episode_entries x where x.episode_id = e.id and x.user_id = p_user)))::integer
  union all
  -- Une note est toujours donnée à la main : elle compte même sur un titre groupé.
  select 'premiere_note', (
    (select count(*) from public.watch_entries where user_id = p_user and rating is not null)
    + (select count(*) from public.episode_entries where user_id = p_user and rating is not null))::integer
  union all
  select 'premier_quiz', (select count(*) from quiz)::integer
  union all
  -- La meilleure partie. Il faut au moins 10 bonnes réponses ET aucune erreur :
  -- un ancien quiz à 5 questions s'arrête à 5 sur 10.
  select 'quiz_parfait', coalesce((select max(correct_count) from quiz where correct_count < 10 or correct_count = total), 0)::integer
  union all
  select 'serie_sept_jours', coalesce((select longest_streak from public.user_stats where user_id = p_user), 0);
$$;

-- ---------- 5. Donner les badges mérités (interdit à l'app) ----------
create or replace function public.award_badges(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.user_badges (user_id, badge_id)
  select p_user, b.id
  from public.badge_progress(p_user) p join public.badges b on b.id = p.badge_id
  where b.is_active and p.progress >= b.goal
  on conflict (user_id, badge_id) do nothing;
$$;

-- Lancé tout seul par la base après un suivi, une note, une visite ou un quiz.
create or replace function public.badges_after_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  -- Cocher une saison modifie aussi la liste : on ne calcule qu'une fois.
  if me is null or pg_trigger_depth() > 1 then return null; end if;
  begin
    perform public.award_badges(me);
  exception when others then
    -- Un souci de badge ne doit jamais empêcher de noter un film ou de jouer.
    raise warning 'badges : %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists trg_watch_entries_badges on public.watch_entries;
create trigger trg_watch_entries_badges after insert or update on public.watch_entries
  for each statement execute function public.badges_after_change();
drop trigger if exists trg_episode_entries_badges on public.episode_entries;
create trigger trg_episode_entries_badges after insert or update on public.episode_entries
  for each statement execute function public.badges_after_change();
drop trigger if exists trg_user_stats_badges on public.user_stats;
create trigger trg_user_stats_badges after update of longest_streak on public.user_stats
  for each statement execute function public.badges_after_change();
drop trigger if exists trg_arena_attempts_badges on public.arena_attempts;
create trigger trg_arena_attempts_badges after update of finished_at on public.arena_attempts
  for each statement execute function public.badges_after_change();

-- ---------- 6. L'écran « Succès » : mes badges et ma progression ----------
-- Seule fonction ouverte à l'app. Elle ne parle que de la personne connectée.
create or replace function public.my_badges()
returns table (id text, title text, description text, icon text, goal integer, progress integer, earned_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return; end if;
  perform public.award_badges(me); -- rattrape un badge manqué
  return query
    select b.id, b.title, b.description, b.icon, b.goal::integer,
           case when u.earned_at is not null then b.goal::integer
                else least(coalesce(p.progress, 0), b.goal::integer) end,
           u.earned_at
    from public.badges b
    left join public.badge_progress(me) p on p.badge_id = b.id
    left join public.user_badges u on u.badge_id = b.id and u.user_id = me
    where b.is_active or u.earned_at is not null -- un badge gagné reste affiché
    order by b.sort_order;
end $$;

-- ---------- 7. Sécurité par ligne (RLS) et droits ----------
alter table public.badges      enable row level security; -- aucune règle : fermée à l'app
alter table public.user_badges enable row level security;

-- Je lis mes badges. Les autres ne les lisent que si je l'ai choisi, et jamais
-- en cas de blocage ou de profil privé non suivi.
drop policy if exists user_badges_select on public.user_badges;
create policy user_badges_select on public.user_badges for select to authenticated
  using (
    user_id = (select auth.uid())
    or (exists (select 1 from public.profiles p where p.id = user_id and p.show_badges)
        and public.can_see_content(user_id, 'public'))
  );

revoke all on public.badges, public.user_badges from public, anon, authenticated;
grant select on public.user_badges to authenticated;
grant update (show_badges) on public.profiles to authenticated;

revoke execute on function public.badge_progress(uuid), public.award_badges(uuid),
  public.badges_after_change(), public.my_badges() from public, anon, authenticated;
grant execute on function public.my_badges() to authenticated;

-- ---------- 8. Les badges déjà mérités ----------
select count(public.award_badges(id)::text) as comptes_verifies from auth.users;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les huit lignes.
-- =====================================================================
with internal(name) as (
  values ('public.badge_progress(uuid)'), ('public.award_badges(uuid)'), ('public.badges_after_change()')
), roles(name) as (values ('anon'), ('authenticated'))
select '1. Il y a 9 badges : 7 visibles et 2 en attente' as controle,
       case when (select count(*) = 9 and count(*) filter (where is_active) = 7 from public.badges)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. La RLS est activée sur les deux tables',
       case when (select bool_and(relrowsecurity) from pg_class
                  where oid in ('public.badges'::regclass, 'public.user_badges'::regclass))
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app ne peut écrire aucun badge',
       case when not exists (
              select 1 from roles r
              cross join (values ('public.badges'), ('public.user_badges')) as t(name)
              cross join (values ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name in ('insert', 'update') and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '4. L''app ne peut pas modifier la marque des actions groupées',
       case when not exists (
              select 1 from roles r cross join (values ('insert'), ('update')) as d(name)
              where has_column_privilege(r.name, 'public.watch_entries', 'bulk_status', d.name))
            then 'OK' else 'PROBLÈME' end
union all
select '5. Les fonctions internes sont interdites à l''app',
       case when not exists (
              select 1 from internal f cross join roles r where has_function_privilege(r.name, f.name, 'execute'))
             and has_function_privilege('authenticated', 'public.my_badges()', 'execute')
             and not has_function_privilege('anon', 'public.my_badges()', 'execute')
            then 'OK' else 'PROBLÈME' end
union all
select '6. Toutes les fonctions ont un search_path fixe',
       case when (select bool_and(coalesce(proconfig::text like '%search_path=%', false)) from pg_proc
                  where oid in (select name::regprocedure from internal union all select 'public.my_badges()'::regprocedure))
            then 'OK' else 'PROBLÈME' end
union all
select '7. Montrer ses badges est coupé par défaut',
       case when (select column_default = 'false' and is_nullable = 'NO' from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'show_badges')
            then 'OK' else 'PROBLÈME' end
union all
select '8. Les quatre déclencheurs sont en place',
       case when (select count(*) = 4 from pg_trigger
                  where tgfoid = 'public.badges_after_change()'::regprocedure and tgenabled <> 'D')
            then 'OK' else 'PROBLÈME' end
order by controle;
