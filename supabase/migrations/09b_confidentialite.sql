-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9b : ma liste et mes stats sont privées
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09 et AVANT le 09d.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- Avant : toute personne connectée pouvait lire la liste, les notes de films,
-- l'XP, le niveau et la série de jours des profils publics (fichier 01).
--
-- Ce qu'il fait :
--   * ces données deviennent privées pour tout le monde, comptes existants compris ;
--   * il ajoute le réglage « partager ma liste et mes stats », coupé par défaut ;
--   * si le réglage est activé, seules les personnes qui me suivent les lisent,
--     jamais une personne bloquée.
--
-- Ce qu'il ne change PAS :
--   * le pseudo et l'avatar restent lisibles par les personnes connectées ;
--   * les commentaires, les moyennes des notes et les réactions ;
--   * les épisodes vus et leurs notes : déjà privés, et jamais partagés.
-- =====================================================================

begin;

-- ---------- 1. Le réglage ----------
alter table public.profiles add column if not exists share_tracking boolean not null default false;
-- La règle profiles_update du fichier 01 limite déjà la modification à MA ligne.
grant update (share_tracking) on public.profiles to authenticated;

-- ---------- 2. Ma liste et mes notes de films ----------
drop policy if exists watch_select on public.watch_entries;
create policy watch_select on public.watch_entries for select to authenticated
  using (
    user_id = (select auth.uid())
    or (exists (select 1 from public.profiles p where p.id = user_id and p.share_tracking)
        and public.can_see_content(user_id, 'followers'))
  );

-- ---------- 3. Mon XP, mon niveau et ma série de jours ----------
drop policy if exists stats_select on public.user_stats;
create policy stats_select on public.user_stats for select to authenticated
  using (
    user_id = (select auth.uid())
    or (exists (select 1 from public.profiles p where p.id = user_id and p.share_tracking)
        and public.can_see_content(user_id, 'followers'))
  );

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les huit lignes.
-- =====================================================================
with rules as (
  select c.relname as tab, p.polname as name, p.polcmd as cmd,
         pg_get_expr(p.polqual, p.polrelid) as reading, pg_get_expr(p.polwithcheck, p.polrelid) as writing
  from pg_policy p join pg_class c on c.oid = p.polrelid
  where c.relnamespace = 'public'::regnamespace
)
select '1. Le partage est coupé par défaut' as controle,
       case when (select column_default = 'false' and is_nullable = 'NO' from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'share_tracking')
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. La RLS est activée sur les profils, la liste, les stats et les épisodes vus',
       case when (select bool_and(relrowsecurity) from pg_class
                  where oid in ('public.profiles'::regclass, 'public.watch_entries'::regclass,
                                'public.user_stats'::regclass, 'public.episode_entries'::regclass))
            then 'OK' else 'PROBLÈME' end
union all
select '3. Une seule règle de lecture sur la liste, et elle suit le réglage',
       case when (select count(*) = 1 and bool_and(reading like '%share_tracking%' and reading like '%followers%')
                  from rules where tab = 'watch_entries' and cmd in ('r', '*'))
            then 'OK' else 'PROBLÈME' end
union all
select '4. Une seule règle de lecture sur les stats, et elle suit le réglage',
       case when (select count(*) = 1 and bool_and(reading like '%share_tracking%' and reading like '%followers%')
                  from rules where tab = 'user_stats' and cmd in ('r', '*'))
            then 'OK' else 'PROBLÈME' end
union all
select '5. Chacun ne modifie que son propre profil',
       case when (select count(*) = 1 and bool_and(
                    replace(replace(reading, '( SELECT auth.uid() AS uid)', 'MOI'), ' ', '') = '(id=MOI)'
                    and replace(replace(writing, '( SELECT auth.uid() AS uid)', 'MOI'), ' ', '') = '(id=MOI)')
                  from rules where tab = 'profiles' and cmd in ('w', '*'))
            then 'OK' else 'PROBLÈME' end
union all
select '6. Le pseudo et l''avatar restent lisibles par les personnes connectées',
       case when has_column_privilege('authenticated', 'public.profiles', 'username', 'select')
             and has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'select')
             and exists (select 1 from rules where tab = 'profiles' and cmd = 'r' and reading like '%is_blocked_with%')
            then 'OK' else 'PROBLÈME' end
union all
select '7. L''app ne peut toujours pas écrire l''XP, le niveau ou la série',
       case when not exists (
              select 1 from (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('insert'), ('update')) as d(name)
              where has_any_column_privilege(r.name, 'public.user_stats', d.name))
             and not has_table_privilege('authenticated', 'public.user_stats', 'delete')
            then 'OK' else 'PROBLÈME' end
union all
select '8. Un visiteur non connecté ne lit rien',
       case when not exists (
              select 1 from (values ('public.profiles'), ('public.watch_entries'), ('public.user_stats'), ('public.episode_entries')) as t(name)
              where has_any_column_privilege('anon', t.name, 'select'))
            then 'OK' else 'PROBLÈME' end
order by controle;
