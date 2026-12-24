-- =====================================================================
-- TV WATCH PARTY - Schéma partie 10 : La Frise et « Lequel d'abord ? »
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 09.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- Ce qu'il fait :
--   * une banque de films, avec leur année et leur source ;
--   * La Frise : 4 manches, 4 films à classer du plus ancien au plus récent ;
--   * « Lequel d'abord ? » : 10 duels de 2 films, 6 secondes chacun ;
--   * un entraînement pour ces deux jeux, sans point ni XP.
--
-- Ce qu'il ne fait PAS :
--   * il n'ajoute et ne valide aucun film (voir supabase/content) ;
--   * il ne touche ni aux parties, ni aux questions, ni au moteur du 08.
--
-- Tant qu'il n'y a pas assez de films VALIDÉS (16 pour La Frise, 20 pour
-- « Lequel d'abord ? »), le défi du jour reste le quiz.
-- =====================================================================

begin;

-- ---------- 1. La banque de films ----------
create table if not exists public.arena_films (
  id uuid primary key default gen_random_uuid(),
  locale text not null default 'fr' check (locale ~ '^[a-z]{2}$'),
  theme_id uuid references public.themes(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  release_year smallint not null check (release_year between 1888 and 2100),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  status text not null default 'brouillon' check (status in ('brouillon', 'validée', 'retirée')),
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Impossible de valider un film sans source.
  check (status <> 'validée' or source_url is not null)
);
-- Deux films ne peuvent pas porter le même titre : le joueur ne saurait pas
-- duquel on parle (pour un remake, écrire par exemple le réalisateur).
create unique index if not exists arena_films_title_key on public.arena_films (locale, lower(btrim(title)));

-- Un nouveau film est toujours un brouillon, quoi qu'on demande.
-- Modifier un film validé le remet en brouillon : il doit être relu.
create or replace function public.arena_films_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'brouillon';
  elsif old.status = 'validée' and new.status = 'validée' and
    (new.locale, new.title, new.release_year, new.source_url)
    is distinct from (old.locale, old.title, old.release_year, old.source_url) then
    new.status := 'brouillon';
  end if;

  if new.status <> 'validée' then
    new.validated_at := null;
  elsif old.status <> 'validée' then
    new.validated_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_arena_films_write on public.arena_films;
create trigger trg_arena_films_write before insert or update on public.arena_films
  for each row execute function public.arena_films_before_write();

-- Les films de chaque manche. "item" = la place dans l'ordre chronologique
-- (0 = le plus ancien). Jamais envoyé à l'app. Le titre et l'année sont copiés :
-- corriger un film ne change pas un défi déjà commencé.
create table if not exists public.arena_round_films (
  round_id uuid not null references public.arena_rounds(id) on delete cascade,
  item smallint not null check (item between 0 and 9),
  film_id uuid not null references public.arena_films(id) on delete restrict,
  title text not null,
  release_year smallint not null,
  primary key (round_id, item),
  unique (round_id, release_year) -- jamais deux films de la même année
);
create index if not exists arena_round_films_film_idx on public.arena_round_films (film_id);

-- RLS activée, aucune règle, aucun droit : l'app n'accède à aucune table.
alter table public.arena_films       enable row level security;
alter table public.arena_round_films enable row level security;
revoke all on public.arena_films, public.arena_round_films from public, anon, authenticated;

-- ---------- 2. Composer les manches (interdit à l'app) ----------

-- Tire p_groups groupes de p_size films validés, sans jamais deux films de la
-- même année dans un groupe, ni un film déjà sorti dans un défi du même jour.
-- Pour un défi : d'abord les films pas vus depuis longtemps. Pour
-- l'entraînement : au hasard. Ne renvoie rien s'il manque des films.
create or replace function public.arena_pick_films(p_day date, p_groups integer, p_size integer, p_practice boolean)
returns table (grp integer, item integer, film uuid, film_title text, film_year smallint)
language plpgsql security definer set search_path = '' as $$
declare
  pool uuid[];
  mixed uuid[];
  ready boolean := false;
begin
  select array_agg(c.id) into pool from (
    select b.id from (
      select a.*, row_number() over (partition by a.release_year order by a.last_day nulls first, a.luck) as same_year
      from (
        select f.id, f.release_year, gen_random_uuid() as luck,
               case when not p_practice then used.last_day end as last_day
        from public.arena_films f
        left join public.themes t on t.id = f.theme_id
        left join lateral (
          select max(ch.day) as last_day
          from public.arena_round_films rf
          join public.arena_rounds r on r.id = rf.round_id
          join public.arena_challenges ch on ch.id = r.challenge_id
          where rf.film_id = f.id
        ) used on true
        where f.status = 'validée' and f.locale = 'fr'
          and (f.theme_id is null or (t.visibility = 'officiel' and t.is_active))
          and used.last_day is distinct from p_day
      ) a
    ) b
    where b.same_year <= p_groups
    order by b.last_day nulls first, b.luck
    limit p_groups * p_size
  ) c;
  if coalesce(cardinality(pool), 0) < p_groups * p_size then return; end if;

  -- On mélange jusqu'à ce que chaque groupe ait des années toutes différentes.
  for attempt in 1..50 loop
    select array_agg(p.id order by gen_random_uuid()) into mixed from unnest(pool) as p(id);
    ready := not exists (
      select 1 from unnest(mixed) with ordinality as m(id, n) join public.arena_films f on f.id = m.id
      group by (m.n - 1) / p_size having count(distinct f.release_year) < p_size);
    exit when ready;
  end loop;
  -- Pas de chance : on distribue les films triés par année, comme des cartes.
  -- Deux films de la même année tombent alors toujours dans deux groupes.
  if not ready then
    select array_agg(d.id order by (d.n - 1) % p_groups, d.n) into mixed from (
      select f.id, row_number() over (order by f.release_year, f.id) as n
      from public.arena_films f where f.id = any (pool)
    ) d;
  end if;

  return query
    select g.place::integer, (row_number() over (partition by g.place order by f.release_year))::integer - 1,
           f.id, f.title, f.release_year
    from (select m.id, (m.n - 1) / p_size + 1 as place from unnest(mixed) with ordinality as m(id, n)) g
    join public.arena_films f on f.id = g.id;
end $$;

-- Écrit les manches d'un défi. false = pas assez de films.
create or replace function public.arena_draw_films(p_challenge uuid, p_set integer, p_rounds integer, p_size integer, p_day date)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  with picked as materialized (
    select * from public.arena_pick_films(p_day, p_rounds, p_size, false)
  ), created as (
    insert into public.arena_rounds (challenge_id, set_no, position)
    select distinct p_challenge, p_set, grp from picked
    returning id, position
  )
  insert into public.arena_round_films (round_id, item, film_id, title, release_year)
  select c.id, p.item, p.film, p.film_title, p.film_year from picked p join created c on c.position = p.grp;
  return found;
end $$;

-- Avant la réponse : les titres seulement, dans l'ordre mélangé du joueur.
create or replace function public.arena_films_view(p_round uuid, p_order smallint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('films', jsonb_agg(f.title order by o.place))
  from unnest(p_order) with ordinality as o(n, place)
  join public.arena_round_films f on f.round_id = p_round and f.item = o.n;
$$;

-- Après la réponse : les mêmes films, avec leur année.
create or replace function public.arena_films_reveal(p_round uuid, p_order smallint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('films', jsonb_agg(jsonb_build_object('title', f.title, 'year', f.release_year) order by o.place))
  from unnest(p_order) with ordinality as o(n, place)
  join public.arena_round_films f on f.round_id = p_round and f.item = o.n;
$$;

-- ---------- 3. La Frise (interdit à l'app) ----------
create or replace function public.arena_frise_draw(p_challenge uuid, p_set integer, p_rounds integer, p_day date) returns boolean
language sql security definer set search_path = '' as $$
  select public.arena_draw_films(p_challenge, p_set, p_rounds, 4, p_day);
$$;

create or replace function public.arena_frise_shuffle(p_round uuid) returns smallint[]
language sql volatile set search_path = '' as $$
  select array(select n::smallint from generate_series(0, 3) n order by gen_random_uuid());
$$;

create or replace function public.arena_frise_view(p_round uuid, p_order smallint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.arena_films_view(p_round, p_order);
$$;

-- Réponse attendue : {"order": [2, 0, 3, 1]}, les places à l'écran du plus
-- ancien au plus récent. On la compare aux 24 ordres possibles : tout le reste
-- (ordre incomplet, film en double, champ en plus) est refusé.
-- Tout juste : 1. Deux films voisins inversés : 0,5. Sinon : 0.
create or replace function public.arena_frise_grade(p_round uuid, p_order smallint[], p_response jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case (p_order[a + 1] > p_order[b + 1])::integer + (p_order[a + 1] > p_order[c + 1])::integer
            + (p_order[a + 1] > p_order[d + 1])::integer + (p_order[b + 1] > p_order[c + 1])::integer
            + (p_order[b + 1] > p_order[d + 1])::integer + (p_order[c + 1] > p_order[d + 1])::integer
         when 0 then 1 when 1 then 0.5 else 0 end
  from generate_series(0, 3) a, generate_series(0, 3) b, generate_series(0, 3) c, generate_series(0, 3) d
  where a not in (b, c, d) and b not in (c, d) and c <> d
    and p_response = jsonb_build_object('order', jsonb_build_array(a, b, c, d));
$$;

create or replace function public.arena_frise_reveal(p_round uuid, p_order smallint[], p_response jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.arena_films_reveal(p_round, p_order) || jsonb_build_object('order', p_response -> 'order');
$$;

-- ---------- 4. « Lequel d'abord ? » (interdit à l'app) ----------
create or replace function public.arena_lequel_draw(p_challenge uuid, p_set integer, p_rounds integer, p_day date) returns boolean
language sql security definer set search_path = '' as $$
  select public.arena_draw_films(p_challenge, p_set, p_rounds, 2, p_day);
$$;

create or replace function public.arena_lequel_shuffle(p_round uuid) returns smallint[]
language sql volatile set search_path = '' as $$
  select array(select n::smallint from generate_series(0, 1) n order by gen_random_uuid());
$$;

create or replace function public.arena_lequel_view(p_round uuid, p_order smallint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.arena_films_view(p_round, p_order);
$$;

-- Réponse attendue : {"choice": 0} ou {"choice": 1}, et rien d'autre.
create or replace function public.arena_lequel_grade(p_round uuid, p_order smallint[], p_response jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_order[n + 1] = 0 then 1 else 0 end
  from generate_series(0, 1) n where p_response = jsonb_build_object('choice', n);
$$;

create or replace function public.arena_lequel_reveal(p_round uuid, p_order smallint[], p_response jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.arena_films_reveal(p_round, p_order) || jsonb_build_object('choice', p_response -> 'choice');
$$;

-- Les deux jeux entrent dans le calendrier. Ils ne sortent que s'ils ont assez
-- de films validés. Pour en mettre un en pause : is_active = false.
insert into public.arena_formats (id, daily_rounds, seconds) values ('frise', 4, 30), ('lequel', 10, 6)
on conflict (id) do nothing;

-- ---------- 5. L'entraînement (appelable par l'app) ----------
-- Renvoie une petite partie avec ses solutions : c'est voulu, car rien n'est
-- noté, enregistré ni récompensé. Aucun film du défi du jour n'y figure.
-- 10 entraînements par minute, avec un compteur à part : s'entraîner ne peut
-- pas bloquer le vrai défi.
create or replace function public.practice_game(p_format text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'utc')::date;
  recent integer;
  time_limit integer;
  rounds jsonb;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;

  perform pg_advisory_xact_lock(hashtextextended(me::text || 'arena_essai', 0));
  insert into public.rate_events (user_id, kind, created_at) values (me, 'arena_essai', clock_timestamp());
  select count(*) into recent from public.rate_events
  where user_id = me and kind = 'arena_essai' and created_at > clock_timestamp() - interval '1 minute';
  if recent > 10 then return jsonb_build_object('status', 'too_fast'); end if;

  select f.seconds into time_limit from public.arena_formats f
  where f.id = p_format and f.id in ('frise', 'lequel') and f.is_active;
  if not found then return jsonb_build_object('status', 'not_available'); end if;

  -- Le défi du jour est tiré d'abord : ses films sont ainsi exclus.
  perform public.arena_ensure_daily(today);

  select jsonb_agg(g.round order by g.grp) into rounds from (
    select m.grp, jsonb_build_object(
      'view', jsonb_build_object('films', jsonb_agg(m.film_title order by m.luck)),
      'solution', jsonb_build_object('films',
        jsonb_agg(jsonb_build_object('title', m.film_title, 'year', m.film_year) order by m.luck))) as round
    from (
      select p.*, gen_random_uuid() as luck
      from public.arena_pick_films(today, case p_format when 'frise' then 3 else 5 end,
                                   case p_format when 'frise' then 4 else 2 end, true) p
    ) m
    group by m.grp
  ) g;
  if rounds is null then return jsonb_build_object('status', 'no_content'); end if;
  return jsonb_build_object('status', 'ok', 'format', p_format, 'seconds', time_limit, 'rounds', rounds);
end $$;

-- ---------- 6. Droits : le strict minimum ----------
revoke execute on function
  public.arena_films_before_write(), public.arena_pick_films(date, integer, integer, boolean),
  public.arena_draw_films(uuid, integer, integer, integer, date),
  public.arena_films_view(uuid, smallint[]), public.arena_films_reveal(uuid, smallint[]),
  public.arena_frise_draw(uuid, integer, integer, date), public.arena_frise_shuffle(uuid),
  public.arena_frise_view(uuid, smallint[]), public.arena_frise_grade(uuid, smallint[], jsonb),
  public.arena_frise_reveal(uuid, smallint[], jsonb),
  public.arena_lequel_draw(uuid, integer, integer, date), public.arena_lequel_shuffle(uuid),
  public.arena_lequel_view(uuid, smallint[]), public.arena_lequel_grade(uuid, smallint[], jsonb),
  public.arena_lequel_reveal(uuid, smallint[], jsonb), public.practice_game(text)
  from public, anon, authenticated;
grant execute on function public.practice_game(text) to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATION (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les six lignes.
-- =====================================================================
with film_tables as (
  select c.oid, c.relrowsecurity from pg_class c
  where c.oid in ('public.arena_films'::regclass, 'public.arena_round_films'::regclass)
), internal as (
  select p.oid, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'arena\_%'
)
select '1. Les tables de films sont protégées par la RLS, sans aucune règle' as controle,
       case when (select count(*) = 2 and bool_and(relrowsecurity) from film_tables)
             and not exists (select 1 from pg_policy p join film_tables t on t.oid = p.polrelid)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app ne peut ni lire ni modifier ces tables',
       case when not exists (
              select 1 from film_tables t
              cross join (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.oid, d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, t.oid, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. Les fonctions internes sont interdites à l''app, avec un search_path fixe',
       case when (select bool_and(not has_function_privilege('authenticated', oid, 'execute')
                                  and not has_function_privilege('anon', oid, 'execute')
                                  and coalesce(proconfig::text like '%search_path=%', false)) from internal)
            then 'OK' else 'PROBLÈME' end
union all
select '4. L''entraînement est ouvert aux connectés seulement',
       case when has_function_privilege('authenticated', 'public.practice_game(text)', 'execute')
             and not has_function_privilege('anon', 'public.practice_game(text)', 'execute')
             and (select proconfig::text like '%search_path=%' from pg_proc where oid = 'public.practice_game(text)'::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '5. Chaque jeu du calendrier a ses cinq fonctions',
       case when not exists (
              select 1 from public.arena_formats f
              cross join (values ('draw'), ('shuffle'), ('view'), ('grade'), ('reveal')) as s(name)
              where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                                and p.proname = 'arena_' || f.id || '_' || s.name))
            then 'OK' else 'PROBLÈME' end
union all
select '6. Aucun film n''est validé sans source',
       case when not exists (select 1 from public.arena_films where status = 'validée' and source_url is null)
            then 'OK' else 'PROBLÈME' end
order by controle;
