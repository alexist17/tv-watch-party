-- =====================================================================
-- TV WATCH PARTY - Schéma partie 2 : corrections des fondations
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 01.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime et ne modifie aucune donnée existante :
-- il ajoute seulement les lignes manquantes.
-- =====================================================================

-- "begin" et "commit" regroupent les corrections : soit tout passe,
-- soit rien n'est changé en cas d'erreur.
begin;

-- ---------- 1. Bloquer par défaut les futures fonctions ----------
-- Par défaut, PostgreSQL laisse tout le monde lancer une nouvelle fonction.
-- Le fichier 01 voulait l'empêcher, mais seulement pour le schéma "public" :
-- PostgreSQL ne tient pas compte de ce blocage s'il est limité à un schéma.
-- Ici, on ne précise pas de schéma : le blocage fonctionne donc vraiment.
--
-- À savoir :
--   * les fonctions qui existent déjà ne changent pas ;
--   * la règle vaut pour les fonctions créées par le même utilisateur que
--     celui qui lance ce fichier ("postgres" dans le SQL Editor) ;
--   * pour chaque future fonction utile à l'app, il faudra l'autoriser :
--     grant execute on function public.ma_fonction() to authenticated;

alter default privileges revoke execute on functions from public;

-- ---------- 2. Compléter les comptes créés avant le fichier 01 ----------
-- À l'inscription, un compte reçoit un profil, des statistiques et un
-- abonnement gratuit. Les comptes plus anciens n'ont rien reçu : on ajoute
-- ce qui leur manque, avec les mêmes valeurs que pour un nouveau compte.
-- "on conflict ... do nothing" veut dire : si la ligne existe déjà,
-- on n'y touche pas.

-- 2a. Le profil, avec un pseudo automatique (user_ + 10 caractères)
insert into public.profiles (id, username)
select u.id, 'user_' || substr(replace(u.id::text, '-', ''), 1, 10)
from auth.users u
on conflict (id) do nothing;

-- 2b. Les statistiques (0 XP, niveau 1, série à 0)
insert into public.user_stats (user_id)
select u.id
from auth.users u
on conflict (user_id) do nothing;

-- 2c. L'abonnement (gratuit)
insert into public.entitlements (user_id)
select u.id
from auth.users u
on conflict (user_id) do nothing;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : ces requêtes ne changent rien)
-- Supabase affiche seulement le résultat de la dernière requête : après
-- Run, tu verras donc le résumé (vérification C).
-- Pour voir A ou B : sélectionne son texte à la souris, puis Run.
-- =====================================================================

-- ---------- A. Les comptes incomplets ----------
-- Attendu : aucune ligne.
select u.id, u.created_at,
       p.id is null      as profil_manquant,
       s.user_id is null as statistiques_manquantes,
       e.user_id is null as abonnement_manquant
from auth.users u
left join public.profiles p     on p.id = u.id
left join public.user_stats s   on s.user_id = u.id
left join public.entitlements e on e.user_id = u.id
where p.id is null or s.user_id is null or e.user_id is null;

-- ---------- B. Qui peut lancer chaque fonction ? ----------
-- Attendu : "visiteur_non_connecte" toujours à false.
-- "utilisateur_connecte" est à true seulement pour les fonctions
-- autorisées à la fin du fichier 01.
select p.oid::regprocedure as fonction,
       has_function_privilege('anon', p.oid, 'execute')          as visiteur_non_connecte,
       has_function_privilege('authenticated', p.oid, 'execute') as utilisateur_connecte
from pg_proc p
where p.pronamespace = 'public'::regnamespace
order by 1;

-- ---------- C. Résumé ----------
-- Attendu : "OK" sur les trois lignes.
select '1. Futures fonctions bloquées par défaut' as controle,
       case when exists (
              -- la règle générale existe...
              select 1 from pg_default_acl d
              where d.defaclrole = (select oid from pg_roles where rolname = current_user)
                and d.defaclobjtype = 'f'
                and d.defaclnamespace = 0
            ) and not exists (
              -- ... et rien n'autorise tout le monde (0), anon ou authenticated
              select 1 from pg_default_acl d
              cross join lateral aclexplode(d.defaclacl) a
              where d.defaclrole = (select oid from pg_roles where rolname = current_user)
                and d.defaclobjtype = 'f'
                and d.defaclnamespace in (0, 'public'::regnamespace)
                and (a.grantee = 0 or a.grantee in (
                      select oid from pg_roles where rolname in ('anon', 'authenticated')))
            )
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Tous les comptes sont complets',
       case when not exists (
              select 1 from auth.users u
              where not exists (select 1 from public.profiles p where p.id = u.id)
                 or not exists (select 1 from public.user_stats s where s.user_id = u.id)
                 or not exists (select 1 from public.entitlements e where e.user_id = u.id)
            )
            then 'OK' else 'PROBLÈME : voir la vérification A' end
union all
select '3. Aucune fonction ouverte aux visiteurs non connectés',
       case when not exists (
              select 1 from pg_proc p
              where p.pronamespace = 'public'::regnamespace
                and has_function_privilege('anon', p.oid, 'execute')
            )
            then 'OK' else 'PROBLÈME : voir la vérification B' end
order by controle;
