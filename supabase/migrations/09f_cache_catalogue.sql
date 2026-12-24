-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9f : mémoire du catalogue (cache)
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 09. Il ne dépend pas des 09b à 09e.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- Ce qu'il fait :
--   * il crée une petite table où la fonction serveur "catalog" garde les
--     rangées de Découvrir pendant 6 heures, pour tout le monde. Ainsi, on ne
--     redemande pas la même chose à TMDB à chaque ouverture de l'écran.
--
-- Ce qu'il ne fait PAS :
--   * aucune donnée personnelle n'y est rangée : seulement des titres publics ;
--   * l'app n'y a aucun accès, ni en lecture, ni en écriture.
-- =====================================================================

begin;

create table if not exists public.catalog_cache (
  key text primary key check (char_length(key) between 1 and 60), -- par exemple "home:1"
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- RLS activée, sans aucune règle : table fermée à l'app.
alter table public.catalog_cache enable row level security;
revoke all on public.catalog_cache from public, anon, authenticated;
-- "service_role" est le rôle de nos fonctions serveur (voir le fichier 03).
grant select, insert, update on public.catalog_cache to service_role;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les trois lignes.
-- =====================================================================
select '1. La RLS est activée, sans aucune règle' as controle,
       case when (select relrowsecurity from pg_class where oid = 'public.catalog_cache'::regclass)
             and not exists (select 1 from pg_policy where polrelid = 'public.catalog_cache'::regclass)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app n''a aucun accès à cette table',
       case when not exists (
              select 1 from (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, 'public.catalog_cache', d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, 'public.catalog_cache', d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. La fonction serveur "catalog" peut lire et écrire',
       case when has_table_privilege('service_role', 'public.catalog_cache', 'select')
             and has_table_privilege('service_role', 'public.catalog_cache', 'insert')
             and has_table_privilege('service_role', 'public.catalog_cache', 'update')
            then 'OK' else 'PROBLÈME' end
order by controle;
