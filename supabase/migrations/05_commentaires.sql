-- =====================================================================
-- TV WATCH PARTY - Schéma partie 5 : commentaires et réactions
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01, 02, 03 et 04.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime aucun commentaire ni aucune réaction.
-- Il remplace certaines règles de sécurité par des règles plus strictes :
-- Supabase peut donc afficher un avertissement, c'est normal.
-- =====================================================================

begin;

-- ---------- 1. Commenter un épisode ou un film ----------
-- Les tables "comments" et "reactions" servaient aux publications.
-- Elles peuvent maintenant viser UNE chose parmi trois :
-- une publication, un épisode ou un film.
alter table public.comments alter column post_id drop not null;
alter table public.comments
  add column if not exists episode_id uuid references public.episodes(id) on delete cascade,
  add column if not exists title_id uuid references public.titles(id) on delete cascade;

alter table public.comments drop constraint if exists comments_one_target;
alter table public.comments add constraint comments_one_target
  check (num_nonnulls(post_id, episode_id, title_id) = 1);

-- La limite de 1000 caractères existe déjà (fichier 01).
-- On refuse en plus les commentaires faits seulement d'espaces.
alter table public.comments drop constraint if exists comments_not_blank;
alter table public.comments add constraint comments_not_blank check (body ~ '\S') not valid;

create index if not exists comments_episode_idx on public.comments (episode_id, created_at desc);
create index if not exists comments_title_idx on public.comments (title_id, created_at desc);

-- La clé des réactions était "personne + publication". On la remplace par un
-- identifiant, puis on garde la règle : une seule réaction par personne.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reactions' and column_name = 'id'
  ) then
    alter table public.reactions drop constraint reactions_pkey;
    alter table public.reactions add column id uuid primary key default gen_random_uuid();
  end if;
end $$;

alter table public.reactions alter column user_id set not null;
alter table public.reactions alter column post_id drop not null;
alter table public.reactions
  add column if not exists episode_id uuid references public.episodes(id) on delete cascade,
  add column if not exists title_id uuid references public.titles(id) on delete cascade;

alter table public.reactions drop constraint if exists reactions_one_target;
alter table public.reactions add constraint reactions_one_target
  check (num_nonnulls(post_id, episode_id, title_id) = 1);

create unique index if not exists reactions_user_post_key on public.reactions (user_id, post_id);
create unique index if not exists reactions_user_episode_key on public.reactions (user_id, episode_id);
create unique index if not exists reactions_user_title_key on public.reactions (user_id, title_id);
create index if not exists reactions_episode_idx on public.reactions (episode_id);
create index if not exists reactions_title_idx on public.reactions (title_id);

-- Un signalement "autre" doit être expliqué.
alter table public.reports drop constraint if exists reports_other_needs_details;
alter table public.reports add constraint reports_other_needs_details
  check (reason <> 'other' or coalesce(details, '') ~ '\S') not valid;

-- ---------- 2. Ai-je vu cet épisode ou ce film ? ----------
-- C'est la fonction au cœur de la protection anti-spoil.
-- Elle ne parle que de la personne connectée, jamais des autres.
create or replace function public.has_seen(p_episode_id uuid, p_title_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.episode_entries e
    where e.user_id = (select auth.uid()) and e.episode_id = p_episode_id
  ) or exists (
    -- Films seulement : une série se commente épisode par épisode.
    select 1 from public.watch_entries w
    join public.titles t on t.id = w.title_id
    where w.user_id = (select auth.uid()) and w.title_id = p_title_id
      and w.status = 'completed' and t.external_id like 'movie:%'
  );
$$;

-- ---------- 3. Le nombre de commentaires, avant d'avoir vu ----------
-- Renvoie UN NOMBRE, rien d'autre : ni texte, ni auteur.
-- Ne compte ni les commentaires masqués, ni ceux des personnes bloquées
-- (dans un sens comme dans l'autre).
create or replace function public.discussion_count(p_episode_id uuid default null, p_title_id uuid default null)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.comments c
  where (select auth.uid()) is not null
    and (c.episode_id = p_episode_id or c.title_id = p_title_id)
    and not c.is_hidden
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = (select auth.uid()) and b.blocked_id = c.author_id)
         or (b.blocker_id = c.author_id and b.blocked_id = (select auth.uid()))
    );
$$;

-- ---------- 4. Le total de chaque réaction ----------
-- "security invoker" = la fonction respecte les règles de sécurité (RLS) de la
-- personne qui l'appelle. Sans avoir vu l'épisode, on ne reçoit donc rien.
create or replace function public.reaction_counts(p_episode_id uuid default null, p_title_id uuid default null)
returns table (kind text, total integer, mine boolean)
language sql stable security invoker set search_path = '' as $$
  select r.kind, count(*)::integer, bool_or(r.user_id = (select auth.uid()))
  from public.reactions r
  where r.episode_id = p_episode_id or r.title_id = p_title_id
  group by r.kind;
$$;

-- ---------- 5. Mes personnes bloquées ----------
-- Un profil bloqué devient invisible : sans cette fonction, on ne pourrait
-- plus retrouver son nom pour le débloquer.
create or replace function public.my_blocked_users() returns table (user_id uuid, username text)
language sql stable security definer set search_path = '' as $$
  select b.blocked_id, p.username
  from public.blocks b
  join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = (select auth.uid())
  order by p.username;
$$;

-- ---------- 6. Anti-spam ----------
-- Une table à part note chaque envoi. Supprimer un commentaire n'efface pas
-- sa trace ici : on ne peut donc pas contourner la limite.
create table if not exists public.rate_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index if not exists rate_events_user_idx on public.rate_events (user_id, kind, created_at);
create index if not exists rate_events_created_idx on public.rate_events (created_at);

-- Personne n'y accède depuis l'app : RLS activée, aucune règle, aucun droit.
alter table public.rate_events enable row level security;
revoke all on public.rate_events from anon, authenticated;

-- Limites : 5 commentaires par minute et 60 par heure, 30 réactions par minute.
create or replace function public.enforce_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  per_minute integer := case tg_table_name when 'comments' then 5 else 30 end;
  per_hour integer := case tg_table_name when 'comments' then 60 else 600 end;
  last_minute integer;
  last_hour integer;
begin
  if me is null then return new; end if; -- action du serveur

  -- Une seule demande à la fois par personne : impossible de passer la limite
  -- en envoyant plusieurs commentaires exactement au même moment.
  perform pg_advisory_xact_lock(hashtextextended(me::text || tg_table_name, 0));

  -- Nettoyage : chaque envoi supprime jusqu'à 100 traces de plus d'une heure,
  -- toutes personnes confondues. La table ne grossit donc pas indéfiniment.
  delete from public.rate_events where id in (
    select id from public.rate_events
    where created_at < now() - interval '1 hour'
    order by created_at limit 100
    for update skip locked
  );

  select count(*) filter (where created_at > now() - interval '1 minute'), count(*)
  into last_minute, last_hour
  from public.rate_events
  where user_id = me and kind = tg_table_name and created_at > now() - interval '1 hour';

  if last_minute >= per_minute or last_hour >= per_hour then
    raise exception 'Vous allez trop vite. Patientez un peu avant de réessayer.' using errcode = 'P0001';
  end if;

  insert into public.rate_events (user_id, kind) values (me, tg_table_name);
  return new;
end $$;

drop trigger if exists trg_comments_rate_limit on public.comments;
create trigger trg_comments_rate_limit before insert on public.comments
  for each row execute function public.enforce_rate_limit();
drop trigger if exists trg_reactions_rate_limit on public.reactions;
create trigger trg_reactions_rate_limit before insert or update on public.reactions
  for each row execute function public.enforce_rate_limit();

-- ---------- 7. Sécurité par ligne (RLS) ----------
-- "to authenticated" = ces règles n'ouvrent rien aux visiteurs non connectés.

-- Lire : il faut avoir vu l'épisode ou le film (ou être modérateur).
-- Les règles du fichier 01 restent : ni masqué, ni bloqué.
drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments for select to authenticated
  using (
    case when post_id is not null then public.can_see_post(post_id)
         else public.has_seen(episode_id, title_id) or public.is_staff() end
    and (not is_hidden or author_id = (select auth.uid()) or public.is_staff())
    and (author_id = (select auth.uid()) or not public.is_blocked_with(author_id))
  );

-- Écrire : en son nom, et seulement après avoir vu.
drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and case when post_id is not null then public.can_see_post(post_id)
             else public.has_seen(episode_id, title_id) end
  );

-- Réactions : mêmes règles. Le blocage s'y applique maintenant aussi.
drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions for select to authenticated
  using (
    case when post_id is not null then public.can_see_post(post_id)
         else public.has_seen(episode_id, title_id) or public.is_staff() end
    and (user_id = (select auth.uid()) or not public.is_blocked_with(user_id))
  );

drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and case when post_id is not null then public.can_see_post(post_id)
             else public.has_seen(episode_id, title_id) end
  );

drop policy if exists reactions_update on public.reactions;
create policy reactions_update on public.reactions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and case when post_id is not null then public.can_see_post(post_id)
             else public.has_seen(episode_id, title_id) end
  );

-- ---------- 8. Droits (le strict minimum) ----------
grant insert (episode_id, title_id) on public.comments to authenticated;
grant insert (episode_id, title_id) on public.reactions to authenticated;

-- On retire d'abord tous les droits d'exécution, puis on autorise uniquement
-- les personnes connectées, et uniquement les fonctions utiles à l'app.
revoke execute on function
  public.has_seen(uuid, uuid), public.discussion_count(uuid, uuid), public.reaction_counts(uuid, uuid),
  public.my_blocked_users(), public.enforce_rate_limit()
  from public, anon, authenticated;
grant execute on function
  public.has_seen(uuid, uuid), public.discussion_count(uuid, uuid), public.reaction_counts(uuid, uuid),
  public.my_blocked_users()
  to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : ces requêtes ne changent rien)
-- Supabase affiche seulement le résultat de la dernière requête : après
-- Run, tu verras donc le résumé (vérification C).
-- Pour voir A ou B : sélectionne son texte à la souris, puis Run.
-- =====================================================================

-- ---------- A. Les nouvelles fonctions ----------
-- Attendu : 5 lignes. "search_path_fixe" toujours à true,
-- "visiteur_non_connecte" toujours à false, et "utilisateur_connecte" à true
-- partout sauf pour enforce_rate_limit (réservée à la base).
select p.oid::regprocedure as fonction,
       exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%') as search_path_fixe,
       has_function_privilege('anon', p.oid, 'execute')          as visiteur_non_connecte,
       has_function_privilege('authenticated', p.oid, 'execute') as utilisateur_connecte
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('has_seen', 'discussion_count', 'reaction_counts', 'my_blocked_users', 'enforce_rate_limit')
order by 1;

-- ---------- B. Les règles des commentaires et des réactions ----------
-- Attendu : 7 lignes, avec {authenticated} dans "pour_qui".
select tablename as table_concernee, policyname as regle, cmd as action, roles as pour_qui
from pg_policies
where schemaname = 'public' and tablename in ('comments', 'reactions')
order by 1, 2;

-- ---------- C. Résumé ----------
-- Attendu : "OK" sur les six lignes.
select '1. La sécurité par ligne est activée' as controle,
       case when (select count(*) from pg_class
                  where oid in ('public.comments'::regclass, 'public.reactions'::regclass,
                                'public.rate_events'::regclass)
                    and relrowsecurity) = 3
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Il faut avoir vu pour lire, écrire ou réagir',
       case when (select count(*) from pg_policies
                  where schemaname = 'public'
                    and policyname in ('comments_select', 'comments_insert', 'reactions_select',
                                       'reactions_insert', 'reactions_update')
                    and coalesce(qual, '') || coalesce(with_check, '') like '%has_seen%') = 5
            then 'OK' else 'PROBLÈME : voir la vérification B' end
union all
select '3. Rien n''est ouvert aux visiteurs non connectés',
       case when not has_any_column_privilege('anon', 'public.comments', 'select')
             and not has_any_column_privilege('anon', 'public.reactions', 'select')
             and not has_any_column_privilege('anon', 'public.rate_events', 'select')
             and not exists (
               select 1 from pg_proc p
               where p.pronamespace = 'public'::regnamespace
                 and p.proname in ('has_seen', 'discussion_count', 'reaction_counts',
                                   'my_blocked_users', 'enforce_rate_limit')
                 and has_function_privilege('anon', p.oid, 'execute'))
            then 'OK' else 'PROBLÈME : voir la vérification A' end
union all
select '4. Les nouvelles fonctions ont un search_path fixe',
       case when (select count(*) from pg_proc p
                  where p.pronamespace = 'public'::regnamespace
                    and p.proname in ('has_seen', 'discussion_count', 'reaction_counts',
                                      'my_blocked_users', 'enforce_rate_limit')
                    and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')) = 5
            then 'OK' else 'PROBLÈME : voir la vérification A' end
union all
select '5. Le compteur renvoie seulement un nombre',
       case when (select prorettype = 'integer'::regtype and not proretset from pg_proc
                  where oid = 'public.discussion_count(uuid, uuid)'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '6. L''anti-spam est actif et inaccessible depuis l''app',
       case when (select count(*) from pg_trigger
                  where tgname in ('trg_comments_rate_limit', 'trg_reactions_rate_limit')
                    and tgenabled = 'O') = 2
             and not has_any_column_privilege('authenticated', 'public.rate_events', 'select')
             and not has_table_privilege('authenticated', 'public.rate_events', 'delete')
            then 'OK' else 'PROBLÈME' end
order by controle;
