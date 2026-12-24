-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9c : fiche acteur, favoris, actions groupées
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 09b, 09d et 09e.
-- Ce fichier peut être lancé plusieurs fois sans risque. Lancé avant le 09d,
-- il s'arrête sans rien changer.
--
-- Ce qu'il fait :
--   * il crée la liste des acteurs, remplie par la fonction serveur "catalog" ;
--   * il crée mes « Acteurs préférés » : je suis la seule personne à les lire ;
--   * il crée les deux actions groupées (« Tout ajouter à ma watchlist » et
--     « Marquer comme vus ») : 50 titres par action, 5 actions par heure ;
--   * il garde UN résumé par action, pour le futur fil d'activité ;
--   * il active le badge « Fan » (premier acteur favori).
--
-- Ce qu'il ne fait PAS :
--   * une action groupée ne donne ni XP, ni badge ;
--   * elle n'invente pas de date : les films marqués vus restent sans date ;
--   * elle ne touche jamais à un titre en cours, abandonné ou déjà vu, ni à une note.
--
-- Si tu relances un jour le 09d, relance ensuite le 09e PUIS ce fichier.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.user_badges') is null or to_regprocedure('public.badges_after_change()') is null then
    raise exception 'Lance d''abord les fichiers 09d et 09e. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Les acteurs (écrits par la fonction serveur "catalog") ----------
create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'tmdb',
  external_id text not null check (external_id ~ '^[0-9]{1,12}$'),
  name text not null,
  profile_path text,
  updated_at timestamptz not null default now(),
  unique (provider, external_id)
);

-- ---------- 2. Mes acteurs préférés ----------
create table if not exists public.favorite_people (
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, person_id)
);
create index if not exists favorite_people_person_idx on public.favorite_people (person_id);

-- ---------- 3. Le résumé des actions groupées ----------
-- Une ligne par action, pas une par titre : « 32 films ajoutés, filmographie de X ».
create table if not exists public.bulk_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  status text not null check (status in ('watchlist', 'completed')),
  title_count smallint not null check (title_count between 1 and 50),
  created_at timestamptz not null default now()
);
create index if not exists bulk_actions_user_idx on public.bulk_actions (user_id, created_at desc);

-- ---------- 4. L'action groupée (appelable par l'app) ----------
-- p_status : 'watchlist' (Tout ajouter) ou 'completed' (Marquer comme vus).
-- Répond toujours par un "status", sans provoquer d'erreur.
create or replace function public.bulk_track(p_person uuid, p_titles uuid[], p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  wanted uuid[];
  changed integer;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  -- On compte avant de lire : une liste énorme est refusée tout de suite.
  if p_status is null or p_status not in ('watchlist', 'completed')
     or coalesce(cardinality(p_titles), 0) not between 1 and 50
     or not exists (select 1 from public.people where id = p_person) then
    return jsonb_build_object('status', 'invalid');
  end if;
  select array_agg(distinct t) into wanted from unnest(p_titles) as t where t is not null;

  -- Une seule action à la fois par personne : impossible de passer la limite
  -- en appuyant deux fois au même moment.
  perform pg_advisory_xact_lock(hashtextextended(me::text || 'groupe', 0));
  delete from public.rate_events r where r.id in (
    select old.id from public.rate_events old
    where old.created_at < now() - interval '1 hour'
    order by old.created_at limit 100
    for update skip locked
  );
  -- Une action refusée ne compte pas : sinon, insister repousserait la fin de l'attente.
  if (select count(*) from public.rate_events r
      where r.user_id = me and r.kind = 'groupe' and r.created_at > clock_timestamp() - interval '1 hour') >= 5 then
    return jsonb_build_object('status', 'too_fast');
  end if;
  insert into public.rate_events (user_id, kind, created_at) values (me, 'groupe', clock_timestamp());

  if p_status = 'watchlist' then
    -- Seulement les titres absents de ma liste.
    insert into public.watch_entries (user_id, title_id, status, bulk_status)
    select me, t.id, 'watchlist', 'watchlist' from public.titles t where t.id = any (wanted)
    on conflict (user_id, title_id) do nothing;
  else
    -- Films déjà sortis seulement. Un film « à voir » passe à « vu » ; rien d'autre ne change.
    insert into public.watch_entries (user_id, title_id, status, bulk_status)
    select me, t.id, 'completed', 'completed' from public.titles t
    where t.id = any (wanted) and t.external_id like 'movie:%'
      and t.release_date <= (now() at time zone 'utc')::date
    on conflict (user_id, title_id) do update set status = 'completed', bulk_status = 'completed'
      where watch_entries.status = 'watchlist';
  end if;
  get diagnostics changed = row_count;

  if changed > 0 then
    insert into public.bulk_actions (user_id, person_id, status, title_count) values (me, p_person, p_status, changed);
  end if;
  return jsonb_build_object('status', 'ok', 'changed', changed);
end $$;

-- ---------- 5. Le badge « Fan » ----------
-- Même calcul que dans le 09d, avec une ligne de plus à la fin : acteur_favori.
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
  select 'serie_sept_jours', coalesce((select longest_streak from public.user_stats where user_id = p_user), 0)
  union all
  select 'acteur_favori', (select count(*) from public.favorite_people where user_id = p_user)::integer;
$$;

drop trigger if exists trg_favorite_people_badges on public.favorite_people;
create trigger trg_favorite_people_badges after insert on public.favorite_people
  for each statement execute function public.badges_after_change();
update public.badges set is_active = true where id = 'acteur_favori' and not is_active;

-- ---------- 6. Sécurité par ligne (RLS) et droits ----------
alter table public.people          enable row level security;
alter table public.favorite_people enable row level security;
alter table public.bulk_actions    enable row level security;

drop policy if exists people_select on public.people;
create policy people_select on public.people for select to authenticated using (true);

drop policy if exists favorite_people_select on public.favorite_people;
create policy favorite_people_select on public.favorite_people for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists favorite_people_insert on public.favorite_people;
create policy favorite_people_insert on public.favorite_people for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists favorite_people_delete on public.favorite_people;
create policy favorite_people_delete on public.favorite_people for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists bulk_actions_select on public.bulk_actions;
create policy bulk_actions_select on public.bulk_actions for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.people, public.favorite_people, public.bulk_actions from public, anon, authenticated;
grant select on public.people, public.bulk_actions to authenticated;
grant select, delete on public.favorite_people to authenticated;
grant insert (user_id, person_id) on public.favorite_people to authenticated;
grant select, insert, update on public.people to service_role; -- la fonction "catalog"

revoke execute on function public.badge_progress(uuid), public.bulk_track(uuid, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.bulk_track(uuid, uuid[], text) to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les huit lignes.
-- =====================================================================
with roles(name) as (values ('anon'), ('authenticated'))
select '1. La RLS est activée sur les trois tables' as controle,
       case when (select bool_and(relrowsecurity) from pg_class
                  where oid in ('public.people'::regclass, 'public.favorite_people'::regclass, 'public.bulk_actions'::regclass))
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Mes favoris et mes actions ne sont lisibles que par moi',
       case when (select count(*) = 4 and bool_and(
                    replace(replace(coalesce(pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)),
                      '( SELECT auth.uid() AS uid)', 'MOI'), ' ', '') = '(user_id=MOI)')
                  from pg_policy where polrelid in ('public.favorite_people'::regclass, 'public.bulk_actions'::regclass))
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app ne peut écrire ni les acteurs, ni les résumés',
       case when not exists (
              select 1 from roles r cross join (values ('public.people'), ('public.bulk_actions')) as t(name)
              cross join (values ('insert'), ('update'), ('delete')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name <> 'delete' and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '4. La fonction serveur "catalog" peut enregistrer les acteurs',
       case when has_table_privilege('service_role', 'public.people', 'select')
             and has_table_privilege('service_role', 'public.people', 'insert')
             and has_table_privilege('service_role', 'public.people', 'update')
            then 'OK' else 'PROBLÈME' end
union all
select '5. L''app ne peut toujours pas écrire la marque des actions groupées',
       case when not exists (
              select 1 from roles r cross join (values ('insert'), ('update')) as d(name)
              where has_column_privilege(r.name, 'public.watch_entries', 'bulk_status', d.name))
            then 'OK' else 'PROBLÈME' end
union all
select '6. L''action groupée : réservée aux personnes connectées, search_path fixe',
       case when (select has_function_privilege('authenticated', oid, 'execute')
                     and not has_function_privilege('anon', oid, 'execute')
                     and coalesce(proconfig::text like '%search_path=%', false)
                  from pg_proc where oid = 'public.bulk_track(uuid,uuid[],text)'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '7. Le calcul des badges reste interdit à l''app',
       case when (select not has_function_privilege('authenticated', oid, 'execute')
                     and not has_function_privilege('anon', oid, 'execute')
                     and coalesce(proconfig::text like '%search_path=%', false)
                  from pg_proc where oid = 'public.badge_progress(uuid)'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '8. Le badge « Fan » est actif, et la limite du 09e est toujours là',
       case when (select is_active from public.badges where id = 'acteur_favori')
             and (select prosrc like '%acteur_favori%' from pg_proc where oid = 'public.badge_progress(uuid)'::regprocedure)
             and (select prosrc like '%rate_events%' from pg_proc where oid = 'public.my_badges()'::regprocedure)
            then 'OK' else 'PROBLÈME' end
order by controle;
