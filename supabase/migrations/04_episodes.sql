-- =====================================================================
-- TV WATCH PARTY - Schéma partie 4 : épisodes vus et notés
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01, 02 et 03.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime et ne modifie aucune donnée existante.
-- =====================================================================

begin;

-- ---------- 1. Les épisodes ----------
-- Remplis par le serveur à partir de TMDB. Chaque épisode est reconnu par son
-- numéro TMDB : s'il change de place, ses notes restent bien les siennes.
create table if not exists public.episodes (
  id uuid primary key default gen_random_uuid(),
  title_id uuid not null references public.titles(id) on delete cascade,
  provider text not null default 'tmdb',
  external_id text not null,
  season_number integer not null check (season_number >= 0),
  episode_number integer not null check (episode_number >= 0),
  name text not null,
  overview text,
  still_path text,
  air_date date,
  updated_at timestamptz not null default now(),
  unique (provider, external_id)
);
create index if not exists episodes_title_season_idx
  on public.episodes (title_id, season_number, episode_number);

-- ---------- 2. Les épisodes vus par chaque personne ----------
-- Une ligne = "j'ai vu cet épisode". La note est facultative.
create table if not exists public.episode_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  episode_id uuid not null references public.episodes(id) on delete cascade,
  rating smallint check (rating between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, episode_id)
);
create index if not exists episode_entries_episode_idx
  on public.episode_entries (episode_id);

drop trigger if exists trg_episode_entries_updated on public.episode_entries;
create trigger trg_episode_entries_updated before update on public.episode_entries
  for each row execute function public.set_updated_at();

-- ---------- 3. Règles automatiques ----------

-- Impossible de marquer comme vu un épisode pas encore diffusé.
-- (Un jour de marge, à cause des fuseaux horaires.)
create or replace function public.episode_entries_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.episodes e
    where e.id = new.episode_id
      and e.air_date > (now() at time zone 'utc')::date + 1
  ) then
    raise exception 'épisode pas encore diffusé';
  end if;
  return new;
end $$;

drop trigger if exists trg_episode_entries_before_insert on public.episode_entries;
create trigger trg_episode_entries_before_insert before insert on public.episode_entries
  for each row execute function public.episode_entries_before_insert();

-- Voir un épisode place la série dans la liste, avec le statut "en cours".
create or replace function public.episode_entries_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.watch_entries (user_id, title_id, status)
  select new.user_id, e.title_id, 'watching'
  from public.episodes e where e.id = new.episode_id
  on conflict (user_id, title_id) do update set status = 'watching'
    where watch_entries.status = 'watchlist';
  return new;
end $$;

drop trigger if exists trg_episode_entries_after_insert on public.episode_entries;
create trigger trg_episode_entries_after_insert after insert on public.episode_entries
  for each row execute function public.episode_entries_after_insert();

-- ---------- 4. Moyennes ----------
-- Elles sont calculées par le serveur. L'app reçoit seulement des moyennes et
-- des totaux : elle ne peut pas savoir qui a donné quelle note.

-- Pour une saison : mon suivi et la moyenne de chaque épisode
create or replace function public.season_stats(p_title_id uuid, p_season integer)
returns table (episode_id uuid, watched boolean, my_rating smallint, average numeric, votes bigint)
language sql stable security definer set search_path = '' as $$
  select e.id,
         coalesce(bool_or(x.user_id = (select auth.uid())), false),
         max(x.rating) filter (where x.user_id = (select auth.uid())),
         round(avg(x.rating), 1),
         count(x.rating)
  from public.episodes e
  left join public.episode_entries x on x.episode_id = e.id
  where e.title_id = p_title_id and e.season_number = p_season
  group by e.id;
$$;

-- Pour toute la série : mes épisodes vus, ma moyenne et celle de tout le monde
create or replace function public.series_stats(p_title_id uuid)
returns table (watched bigint, my_average numeric, my_votes bigint, average numeric, votes bigint)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where x.user_id = (select auth.uid())),
         round(avg(x.rating) filter (where x.user_id = (select auth.uid())), 1),
         count(x.rating) filter (where x.user_id = (select auth.uid())),
         round(avg(x.rating), 1),
         count(x.rating)
  from public.episodes e
  join public.episode_entries x on x.episode_id = e.id
  where e.title_id = p_title_id;
$$;

-- ---------- 5. Sécurité par ligne (RLS) ----------
alter table public.episodes        enable row level security;
alter table public.episode_entries enable row level security;

-- Toute personne connectée peut lire les épisodes
drop policy if exists episodes_select on public.episodes;
create policy episodes_select on public.episodes for select to authenticated using (true);

-- Chacun voit et modifie uniquement ses propres épisodes vus
drop policy if exists episode_entries_select on public.episode_entries;
create policy episode_entries_select on public.episode_entries for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists episode_entries_insert on public.episode_entries;
create policy episode_entries_insert on public.episode_entries for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists episode_entries_update on public.episode_entries;
create policy episode_entries_update on public.episode_entries for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists episode_entries_delete on public.episode_entries;
create policy episode_entries_delete on public.episode_entries for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------- 6. Droits (le strict minimum) ----------
revoke all on public.episodes, public.episode_entries from anon, authenticated;
grant select on public.episodes to authenticated;
grant select, delete on public.episode_entries to authenticated;
grant insert (user_id, episode_id, rating) on public.episode_entries to authenticated;
grant update (rating) on public.episode_entries to authenticated;

-- Le serveur remplit les épisodes, sans pouvoir les supprimer
grant select, insert, update on public.episodes to service_role;

revoke execute on function
  public.episode_entries_before_insert(), public.episode_entries_after_insert(),
  public.season_stats(uuid, integer), public.series_stats(uuid)
  from public, anon, authenticated;
grant execute on function public.season_stats(uuid, integer), public.series_stats(uuid) to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATION (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les quatre lignes.
-- =====================================================================
select '1. La sécurité par ligne est activée' as controle,
       case when (select count(*) from pg_class
                  where oid in ('public.episodes'::regclass, 'public.episode_entries'::regclass)
                    and relrowsecurity) = 2
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Le serveur peut remplir les épisodes',
       case when has_table_privilege('service_role', 'public.episodes', 'select')
             and has_table_privilege('service_role', 'public.episodes', 'insert')
             and has_table_privilege('service_role', 'public.episodes', 'update')
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app peut lire les épisodes, mais pas les modifier',
       case when has_table_privilege('authenticated', 'public.episodes', 'select')
             and not has_any_column_privilege('authenticated', 'public.episodes', 'insert')
             and not has_any_column_privilege('authenticated', 'public.episodes', 'update')
             and not has_table_privilege('authenticated', 'public.episodes', 'delete')
            then 'OK' else 'PROBLÈME' end
union all
select '4. Rien n''est ouvert aux visiteurs non connectés',
       case when not has_table_privilege('anon', 'public.episodes', 'select')
             and not has_table_privilege('anon', 'public.episode_entries', 'select')
             and not has_function_privilege('anon', 'public.season_stats(uuid, integer)', 'execute')
             and not has_function_privilege('anon', 'public.series_stats(uuid)', 'execute')
            then 'OK' else 'PROBLÈME' end
order by controle;
