-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9g : limites du catalogue et genres
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09f et AVANT de redéployer la fonction "catalog".
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- L'ordre complet est dans supabase/README_ordre_de_lancement.md.
--
-- Ce qu'il fait :
--   * il limite les demandes au catalogue, par personne et pour toute l'app ;
--   * il ajoute les genres des titres (pour le futur badge « Explorateur ») ;
--   * il efface les réponses de TMDB gardées depuis plus de 30 jours.
--
-- Ce qu'il ne fait PAS :
--   * il ne garde ni les recherches, ni les titres regardés : seulement des nombres ;
--   * il n'efface aucun titre et aucune donnée de compte.
--
-- ATTENTION : la nouvelle fonction "catalog" refuse toute demande si ce fichier
-- n'a pas été lancé. L'ancienne continue de marcher avec ou sans lui.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.catalog_cache') is null then
    raise exception 'Lance d''abord le fichier 09f_cache_catalogue.sql. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Les réglages ----------
-- kind   : search (recherche), browse (rangées, filtres, fiches),
--          for_you (« Pour toi », à venir), total (toute l'app réunie).
-- period : second, minute ou hour.
-- « total » compte les vrais appels à TMDB. Les autres comptent les demandes d'une
-- personne : une recherche filtrée compte pour 3, car elle lit 3 pages.
-- Pour changer un nombre plus tard : Table Editor > catalog_limits.
create table if not exists public.catalog_limits (
  kind text not null check (kind in ('search', 'browse', 'for_you', 'total')),
  period text not null check (period in ('second', 'minute', 'hour')),
  maximum integer not null check (maximum >= 0),
  primary key (kind, period)
);
insert into public.catalog_limits (kind, period, maximum) values
  ('search',  'minute', 30), ('search',  'hour', 200),
  ('browse',  'minute', 60), ('browse',  'hour', 600),
  ('for_you', 'minute', 5),  ('for_you', 'hour', 30),
  -- TMDB accepte environ 40 appels par seconde : on reste en dessous.
  ('total',   'second', 30), ('total',   'hour', 20000)
on conflict (kind, period) do nothing; -- tes réglages ne sont pas remplacés

-- ---------- 2. Les compteurs ----------
-- Une seule ligne par personne, sorte et durée : elle repart à zéro toute seule.
create table if not exists public.catalog_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  period text not null,
  started_at timestamptz not null,
  used integer not null,
  primary key (user_id, kind, period),
  foreign key (kind, period) references public.catalog_limits (kind, period) on delete cascade
);
create table if not exists public.catalog_usage_total (
  period text primary key,
  started_at timestamptz not null,
  used integer not null
);

-- ---------- 3. Le contrôle (appelé seulement par la fonction "catalog") ----------
-- Répond « ok », « user » (cette personne va trop vite) ou « app » (trop de
-- demandes en même temps dans toute l'app). Une demande refusée ne compte pas.
create or replace function public.catalog_allow(p_user uuid, p_kind text, p_cost integer, p_calls integer) returns text
language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz;
begin
  if p_user is null or p_kind is null or p_kind = 'total'
     or p_cost is null or p_cost not between 1 and 20 or p_calls is null or p_calls not between 0 and 20
     or not exists (select 1 from public.catalog_limits l where l.kind = p_kind)
     or not exists (select 1 from public.catalog_limits l where l.kind = 'total') then
    raise exception 'catalog_allow : demande incorrecte';
  end if;

  -- Une seule demande à la fois par personne : impossible de passer la limite
  -- en envoyant dix demandes au même moment.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || 'catalogue', 0));
  moment := clock_timestamp();
  if exists (
    select 1 from public.catalog_limits l
    left join public.catalog_usage u on u.user_id = p_user and u.kind = l.kind and u.period = l.period
      and u.started_at = date_trunc(l.period, moment, 'UTC')
    where l.kind = p_kind and coalesce(u.used, 0) + p_cost > l.maximum
  ) then
    return 'user';
  end if;

  if p_calls > 0 then
    -- Le compteur de toute l'app, lui aussi une demande à la fois.
    perform pg_advisory_xact_lock(hashtextextended('catalogue total', 0));
    moment := clock_timestamp();
    if exists (
      select 1 from public.catalog_limits l
      left join public.catalog_usage_total u on u.period = l.period and u.started_at = date_trunc(l.period, moment, 'UTC')
      where l.kind = 'total' and coalesce(u.used, 0) + p_calls > l.maximum
    ) then
      return 'app';
    end if;
    insert into public.catalog_usage_total as u (period, started_at, used)
    select l.period, date_trunc(l.period, moment, 'UTC'), p_calls from public.catalog_limits l where l.kind = 'total'
    on conflict (period) do update set started_at = excluded.started_at,
      used = case when u.started_at = excluded.started_at then u.used else 0 end + excluded.used;
  end if;

  insert into public.catalog_usage as u (user_id, kind, period, started_at, used)
  select p_user, l.kind, l.period, date_trunc(l.period, moment, 'UTC'), p_cost from public.catalog_limits l where l.kind = p_kind
  on conflict (user_id, kind, period) do update set started_at = excluded.started_at,
    used = case when u.started_at = excluded.started_at then u.used else 0 end + excluded.used;
  return 'ok';
end $$;

-- ---------- 4. Le ménage du cache ----------
-- TMDB interdit de garder ses données plus de 6 mois : ici, 30 jours au maximum.
create or replace function public.catalog_cache_clean() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.catalog_cache where updated_at < now() - interval '30 days';
  return null;
end $$;

drop trigger if exists trg_catalog_cache_clean on public.catalog_cache;
create trigger trg_catalog_cache_clean after insert on public.catalog_cache
  for each statement execute function public.catalog_cache_clean();

-- ---------- 5. Les genres ----------
-- Les numéros de genres de TMDB (18 = drame). Vide = pas encore connu : le titre
-- se complète tout seul la prochaine fois que "catalog" le reçoit de TMDB.
alter table public.titles add column if not exists genre_ids smallint[] check (cardinality(genre_ids) <= 30);

-- ---------- 6. Sécurité ----------
-- RLS activée, sans aucune règle : tables fermées à l'app.
alter table public.catalog_limits      enable row level security;
alter table public.catalog_usage       enable row level security;
alter table public.catalog_usage_total enable row level security;
revoke all on public.catalog_limits, public.catalog_usage, public.catalog_usage_total
  from public, anon, authenticated, service_role;

revoke execute on function public.catalog_allow(uuid, text, integer, integer), public.catalog_cache_clean()
  from public, anon, authenticated, service_role;
grant execute on function public.catalog_allow(uuid, text, integer, integer) to service_role;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les sept lignes.
-- =====================================================================
with tabs(name) as (
  values ('public.catalog_limits'), ('public.catalog_usage'), ('public.catalog_usage_total')
), roles(name) as (values ('anon'), ('authenticated'))
select '1. La RLS est activée sur les trois tables, sans aucune règle' as controle,
       case when (select bool_and(relrowsecurity) from pg_class where oid in (select name::regclass from tabs))
             and not exists (select 1 from pg_policy where polrelid in (select name::regclass from tabs))
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app n''a aucun accès à ces tables',
       case when not exists (
              select 1 from roles r cross join tabs t
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. Le contrôle est réservé à la fonction serveur "catalog"',
       case when has_function_privilege('service_role', 'public.catalog_allow(uuid,text,integer,integer)', 'execute')
             and not exists (
               select 1 from roles r cross join (values
                 ('public.catalog_allow(uuid,text,integer,integer)'), ('public.catalog_cache_clean()')) as f(name)
               where has_function_privilege(r.name, f.name, 'execute'))
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les fonctions ont un search_path fixe',
       case when (select count(*) = 2 and bool_and(coalesce(proconfig::text like '%search_path=%', false)) from pg_proc
                  where oid in ('public.catalog_allow(uuid,text,integer,integer)'::regprocedure, 'public.catalog_cache_clean()'::regprocedure))
            then 'OK' else 'PROBLÈME' end
union all
select '5. Il y a une limite par personne et un plafond pour toute l''app',
       case when (select count(distinct kind) = 4 and count(*) >= 8 from public.catalog_limits)
            then 'OK' else 'PROBLÈME' end
union all
select '6. Le ménage du cache est en place',
       case when exists (select 1 from pg_trigger where tgrelid = 'public.catalog_cache'::regclass
                         and tgfoid = 'public.catalog_cache_clean()'::regprocedure and tgenabled <> 'D')
            then 'OK' else 'PROBLÈME' end
union all
select '7. Les genres : lisibles par l''app, modifiables seulement par le serveur',
       case when has_column_privilege('authenticated', 'public.titles', 'genre_ids', 'select')
             and not has_column_privilege('authenticated', 'public.titles', 'genre_ids', 'insert')
             and not has_column_privilege('authenticated', 'public.titles', 'genre_ids', 'update')
             and has_column_privilege('service_role', 'public.titles', 'genre_ids', 'insert')
             and has_column_privilege('service_role', 'public.titles', 'genre_ids', 'update')
            then 'OK' else 'PROBLÈME' end
order by controle;
