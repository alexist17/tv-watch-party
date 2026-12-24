-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9e : limite d'appels de l'écran « Succès »
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09d.
-- Ce fichier peut être lancé plusieurs fois sans risque : il ne touche à aucun
-- badge gagné. Lancé trop tôt (avant le 09d), il s'arrête sans rien changer.
--
-- Il remplace seulement la fonction my_badges() : 20 appels par minute et par
-- personne, avec le même mécanisme que les jeux (table rate_events).
-- Au-delà, elle renvoie une liste vide, sans calcul, et l'app affiche « Réessaie
-- dans un instant ». Pas d'erreur : elle annulerait la trace de l'appel refusé.
--
-- Si tu relances un jour le fichier 09d, il enlève la limite : relance alors
-- celui-ci juste après pour la remettre.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.award_badges(uuid)') is null
     or to_regprocedure('public.badge_progress(uuid)') is null then
    raise exception 'Lance d''abord le fichier 09d_badges.sql. Rien n''a été changé.';
  end if;
end $$;

create or replace function public.my_badges()
returns table (id text, title text, description text, icon text, goal integer, progress integer, earned_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  recent integer;
begin
  if me is null then return; end if;

  -- Une seule demande à la fois par personne, jusqu'à la fin de l'appel.
  perform pg_advisory_xact_lock(hashtextextended(me::text || 'badges', 0));
  -- Nettoyage des vieilles traces, comme dans le fichier 08.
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

revoke execute on function public.my_badges() from public, anon, authenticated;
grant execute on function public.my_badges() to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les trois lignes.
-- =====================================================================
select '1. La limite d''appels est en place' as controle,
       case when (select prosrc like '%rate_events%' and prosrc like '%recent > 20%'
                  from pg_proc where oid = 'public.my_badges()'::regprocedure)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. my_badges() : réservée aux personnes connectées, search_path fixe',
       case when (select has_function_privilege('authenticated', oid, 'execute')
                     and not has_function_privilege('anon', oid, 'execute')
                     and coalesce(proconfig::text like '%search_path=%', false)
                  from pg_proc where oid = 'public.my_badges()'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app ne peut ni lire ni effacer les traces d''appels',
       case when not exists (
              select 1 from (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete')) as d(name)
              where has_table_privilege(r.name, 'public.rate_events', d.name))
            then 'OK' else 'PROBLÈME' end
order by controle;
