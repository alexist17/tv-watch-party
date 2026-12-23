-- =====================================================================
-- TV WATCH PARTY - Schéma partie 3 : catalogue rempli par le serveur
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 et 02.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime et ne modifie aucune donnée existante.
-- =====================================================================

begin;

-- ---------- 1. Autoriser le serveur à remplir le catalogue ----------
-- "service_role" est le rôle de nos fonctions serveur. Supabase ne lui
-- donne plus automatiquement accès aux nouvelles tables : on l'autorise
-- donc à lire, ajouter et mettre à jour les titres, mais pas à les supprimer.
-- Rien ne change pour l'app : elle peut seulement lire le catalogue.
grant select, insert, update on public.titles to service_role;

-- ---------- 2. Empêcher les doublons ----------
-- Un titre TMDB ne doit exister qu'une fois, même si sa catégorie change
-- (par exemple de "tv" à "documentary"). Sinon, les listes et les avis des
-- utilisateurs seraient répartis entre deux fiches du même titre.
create unique index if not exists titles_provider_external_id_key
  on public.titles (provider, external_id);

commit;

-- =====================================================================
-- VÉRIFICATION (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les trois lignes.
-- =====================================================================
select '1. Le serveur peut remplir le catalogue' as controle,
       case when has_table_privilege('service_role', 'public.titles', 'select')
             and has_table_privilege('service_role', 'public.titles', 'insert')
             and has_table_privilege('service_role', 'public.titles', 'update')
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Les doublons sont impossibles',
       case when to_regclass('public.titles_provider_external_id_key') is not null
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app peut lire le catalogue, mais pas le modifier',
       case when has_table_privilege('authenticated', 'public.titles', 'select')
             and not has_table_privilege('authenticated', 'public.titles', 'insert')
             and not has_table_privilege('authenticated', 'public.titles', 'update')
             and not has_table_privilege('authenticated', 'public.titles', 'delete')
             and not has_table_privilege('anon', 'public.titles', 'select')
            then 'OK' else 'PROBLÈME' end
order by controle;
