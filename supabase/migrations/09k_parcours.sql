-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9k : Parcours et contrôle des filmographies
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le 09j. Redéploie ensuite "catalog" tout de suite : entre les
-- deux, les actions groupées de la fiche acteur sont refusées.
-- Ce fichier peut être lancé plusieurs fois sans risque.
--
-- Ce qu'il fait :
--   * il crée les Parcours (« Tous les films Marvel ») et leur liste de films.
--     Un film n'apparaît dans l'app que si TOI, tu l'as passé à « validée » ;
--   * il crée la table « acteur, titre », remplie par la fonction serveur
--     "catalog" : une action groupée n'accepte plus que les titres de cet acteur ;
--   * il ajoute la même action groupée pour les films d'un Parcours.
--
-- Ce qu'il ne fait PAS :
--   * aucun Parcours n'est ajouté ici, et rien n'est validé ;
--   * cocher un Parcours ne donne ni XP, ni badge.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.arena_day(timestamptz,text)') is null or to_regclass('public.bulk_actions') is null then
    raise exception 'Lance d''abord le fichier 09j_ligues.sql. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Qui a joué dans quoi (écrit par la fonction serveur "catalog") ----------
create table if not exists public.person_titles (
  person_id uuid not null references public.people(id) on delete cascade,
  title_id uuid not null references public.titles(id) on delete cascade,
  primary key (person_id, title_id)
);
create index if not exists person_titles_title_idx on public.person_titles (title_id);

-- ---------- 2. Les Parcours ----------
create table if not exists public.journeys (
  id text primary key check (id ~ '^[a-z0-9_]{2,30}$'), -- par exemple 'marvel'
  name text not null check (char_length(name) between 3 and 60),
  position smallint not null default 0, -- l'ordre d'affichage
  created_at timestamptz not null default now()
);
-- "label" est là pour toi, dans Table Editor. L'app affiche le titre de TMDB.
create table if not exists public.journey_titles (
  journey_id text not null references public.journeys(id) on delete cascade,
  position smallint not null check (position between 1 and 500),
  external_id text not null check (external_id ~ '^movie:[0-9]{1,12}$'),
  label text not null check (char_length(label) between 1 and 200),
  source_url text not null check (source_url ~ '^https://'),
  status text not null default 'brouillon' check (status in ('brouillon', 'validée', 'retirée')),
  primary key (journey_id, external_id),
  unique (journey_id, position)
);

-- ---------- 3. Les résumés : une action vient d'un acteur OU d'un Parcours ----------
alter table public.bulk_actions alter column person_id drop not null;
alter table public.bulk_actions add column if not exists journey_id text references public.journeys(id) on delete cascade;
alter table public.bulk_actions drop constraint if exists bulk_actions_origin_check;
alter table public.bulk_actions add constraint bulk_actions_origin_check check (num_nonnulls(person_id, journey_id) = 1);

-- ---------- 4. L'action groupée, commune aux deux (fonction interne) ----------
-- Mêmes règles que dans le 09c. "p_allowed" = les titres que cette page contient
-- vraiment : tout autre titre envoyé par l'app est ignoré.
create or replace function public.bulk_apply(
  p_user uuid, p_person uuid, p_journey text, p_titles uuid[], p_allowed uuid[], p_status text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wanted uuid[];
  changed integer;
begin
  select array_agg(distinct t) into wanted from unnest(p_titles) as t where t = any (p_allowed);
  if wanted is null then return jsonb_build_object('status', 'invalid'); end if;

  -- 5 actions par heure, acteurs et Parcours réunis.
  if not public.rate_allow(p_user, 'groupe', 5, interval '1 hour') then
    return jsonb_build_object('status', 'too_fast');
  end if;

  if p_status = 'watchlist' then
    -- Seulement les titres absents de ma liste.
    insert into public.watch_entries (user_id, title_id, status, bulk_status)
    select p_user, t.id, 'watchlist', 'watchlist' from public.titles t where t.id = any (wanted)
    on conflict (user_id, title_id) do nothing;
  else
    -- Films déjà sortis seulement. Un film « à voir » passe à « vu » ; rien d'autre ne change.
    insert into public.watch_entries (user_id, title_id, status, bulk_status)
    select p_user, t.id, 'completed', 'completed' from public.titles t
    where t.id = any (wanted) and t.external_id like 'movie:%' and t.release_date <= public.arena_day()
    on conflict (user_id, title_id) do update set status = 'completed', bulk_status = 'completed'
      where watch_entries.status = 'watchlist';
  end if;
  get diagnostics changed = row_count;

  if changed > 0 then
    insert into public.bulk_actions (user_id, person_id, journey_id, status, title_count)
    values (p_user, p_person, p_journey, p_status, changed);
  end if;
  return jsonb_build_object('status', 'ok', 'changed', changed);
end $$;

create or replace function public.bulk_track(p_person uuid, p_titles uuid[], p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  -- On compte avant de lire : une liste énorme est refusée tout de suite.
  if p_status is null or p_status not in ('watchlist', 'completed') or coalesce(cardinality(p_titles), 0) not between 1 and 50 then
    return jsonb_build_object('status', 'invalid');
  end if;
  return public.bulk_apply(me, p_person, null, p_titles,
    array(select pt.title_id from public.person_titles pt where pt.person_id = p_person), p_status);
end $$;

create or replace function public.journey_track(p_journey text, p_titles uuid[], p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if p_status is null or p_status not in ('watchlist', 'completed') or coalesce(cardinality(p_titles), 0) not between 1 and 50 then
    return jsonb_build_object('status', 'invalid');
  end if;
  return public.bulk_apply(me, null, p_journey, p_titles,
    array(select t.id from public.journey_titles jt
          join public.titles t on t.provider = 'tmdb' and t.external_id = jt.external_id
          where jt.journey_id = p_journey and jt.status = 'validée'), p_status);
end $$;

-- ---------- 5. Lire les Parcours ----------
-- La liste, avec mon avancée. Un Parcours sans aucun film validé n'existe pas pour l'app.
create or replace function public.my_journeys() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  return jsonb_build_object('status', 'ok', 'journeys', coalesce((
    select jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name, 'total', n.total, 'seen', n.seen) order by j.position, j.name)
    from public.journeys j cross join lateral (
      select count(*) as total, count(w.id) as seen
      from public.journey_titles jt
      left join public.titles t on t.provider = 'tmdb' and t.external_id = jt.external_id
      left join public.watch_entries w on w.title_id = t.id and w.user_id = me and w.status = 'completed'
      where jt.journey_id = j.id and jt.status = 'validée'
    ) n
    where n.total > 0), '[]'::jsonb));
end $$;

-- Un Parcours : ses films dans l'ordre, et mon statut pour chacun.
-- "missing" = films que "catalog" n'a pas encore chargés. « Et maintenant ? » est
-- le premier film ni vu, ni abandonné : l'app le trouve dans cette liste.
create or replace function public.journey_detail(p_journey text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  found jsonb;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  select jsonb_build_object('status', 'ok', 'id', j.id, 'name', j.name,
    'missing', count(*) filter (where t.id is null),
    'titles', coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'external_id', t.external_id, 'media_type', t.media_type, 'title', t.title,
      'original_title', t.original_title, 'overview', t.overview, 'poster_path', t.poster_path,
      'release_date', t.release_date, 'my_status', w.status) order by jt.position) filter (where t.id is not null), '[]'::jsonb))
  into found
  from public.journeys j
  join public.journey_titles jt on jt.journey_id = j.id and jt.status = 'validée'
  left join public.titles t on t.provider = 'tmdb' and t.external_id = jt.external_id
  left join public.watch_entries w on w.title_id = t.id and w.user_id = me
  where j.id = p_journey group by j.id, j.name;
  return coalesce(found, jsonb_build_object('status', 'not_available'));
end $$;

-- ---------- 6. Sécurité ----------
-- RLS activée, sans aucune règle : tables fermées à l'app.
alter table public.person_titles  enable row level security;
alter table public.journeys       enable row level security;
alter table public.journey_titles enable row level security;
revoke all on public.person_titles, public.journeys, public.journey_titles from public, anon, authenticated, service_role;
-- La fonction serveur "catalog" remplit les filmographies et lit les Parcours.
-- Elle ne peut pas valider un film.
grant select, insert on public.person_titles to service_role;
grant select on public.journeys, public.journey_titles to service_role;

revoke execute on function public.bulk_apply(uuid, uuid, text, uuid[], uuid[], text), public.bulk_track(uuid, uuid[], text),
  public.journey_track(text, uuid[], text), public.my_journeys(), public.journey_detail(text)
  from public, anon, authenticated, service_role;
grant execute on function public.bulk_track(uuid, uuid[], text), public.journey_track(text, uuid[], text),
  public.my_journeys(), public.journey_detail(text) to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les six lignes.
-- =====================================================================
with tabs(name) as (
  values ('public.person_titles'), ('public.journeys'), ('public.journey_titles')
), roles(name) as (values ('anon'), ('authenticated')), open_functions(name) as (
  values ('public.bulk_track(uuid,uuid[],text)'), ('public.journey_track(text,uuid[],text)'),
         ('public.my_journeys()'), ('public.journey_detail(text)')
)
select '1. La RLS est activée sur les trois tables, sans aucune règle' as controle,
       case when (select bool_and(relrowsecurity) from pg_class where oid in (select name::regclass from tabs))
             and not exists (select 1 from pg_policy where polrelid in (select name::regclass from tabs))
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app n''a aucun accès direct à ces tables',
       case when not exists (
              select 1 from roles r cross join tabs t
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. La fonction serveur "catalog" ne peut pas valider un film',
       case when has_table_privilege('service_role', 'public.journey_titles', 'select')
             and has_table_privilege('service_role', 'public.person_titles', 'insert')
             and not has_any_column_privilege('service_role', 'public.journey_titles', 'insert')
             and not has_any_column_privilege('service_role', 'public.journey_titles', 'update')
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les quatre fonctions sont réservées aux personnes connectées',
       case when (select bool_and(has_function_privilege('authenticated', name, 'execute')
                     and not has_function_privilege('anon', name, 'execute')) from open_functions)
             and not has_function_privilege('authenticated', 'public.bulk_apply(uuid,uuid,text,uuid[],uuid[],text)', 'execute')
            then 'OK' else 'PROBLÈME' end
union all
select '5. Toutes les fonctions ont un search_path fixe',
       case when (select bool_and(coalesce(proconfig::text like '%search_path=%', false)) from pg_proc
                  where oid in (select name::regprocedure from open_functions
                                union all select 'public.bulk_apply(uuid,uuid,text,uuid[],uuid[],text)'::regprocedure))
            then 'OK' else 'PROBLÈME' end
union all
select '6. Une action groupée ne vient que d''un acteur ou d''un Parcours',
       case when exists (select 1 from pg_constraint where conrelid = 'public.bulk_actions'::regclass
                         and conname = 'bulk_actions_origin_check' and convalidated)
            then 'OK' else 'PROBLÈME' end
order by controle;
