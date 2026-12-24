-- =====================================================================
-- TV WATCH PARTY - Schéma partie 7 : le quiz du jour
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 06.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime et ne modifie aucune donnée existante.
-- Il ne contient aucune question et aucun thème.
--
-- Principe : l'app n'a AUCUN accès aux tables de ce fichier. Elle passe par
-- quatre fonctions (partie 7), qui ne donnent une bonne réponse
-- qu'après la réponse du joueur.
-- =====================================================================

begin;

-- ---------- 1. Les thèmes ----------
-- Table prête pour plus tard. Elle reste vide pour l'instant.
create table if not exists public.themes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  family text not null check (char_length(btrim(family)) between 1 and 60),
  type text not null check (char_length(btrim(type)) between 1 and 40),
  visibility text not null default 'prive' check (visibility in ('officiel', 'public', 'prive')),
  owner_id uuid references auth.users(id) on delete cascade, -- vide = thème de l'équipe
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  -- Un thème officiel n'appartient à aucun joueur ; un thème privé, si.
  constraint themes_owner_check check (
    (visibility <> 'officiel' or owner_id is null) and (visibility <> 'prive' or owner_id is not null)
  )
);
create index if not exists themes_owner_idx on public.themes (owner_id);

-- ---------- 2. La banque de questions ----------
-- Il n'y a pas de "numéro de la bonne réponse" : la bonne réponse a sa propre
-- colonne, et l'ordre d'affichage est tiré au sort pour chaque joueur.
create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  -- Pour ajouter un jeu ou un format plus tard : élargir ces deux listes.
  game_type text not null default 'quiz' check (game_type in ('quiz')),
  format text not null default 'choix_multiple' check (format in ('choix_multiple')),
  locale text not null default 'fr' check (locale ~ '^[a-z]{2}$'),
  theme_id uuid references public.themes(id) on delete set null,
  question text not null check (char_length(btrim(question)) between 10 and 300),
  correct_answer text not null check (char_length(btrim(correct_answer)) between 1 and 100),
  wrong_answer_1 text check (char_length(btrim(wrong_answer_1)) between 1 and 100),
  wrong_answer_2 text check (char_length(btrim(wrong_answer_2)) between 1 and 100),
  wrong_answer_3 text check (char_length(btrim(wrong_answer_3)) between 1 and 100),
  explanation text check (char_length(btrim(explanation)) between 1 and 500),
  source_url text check (source_url ~ '^https://[^[:space:]]+$'),
  status text not null default 'brouillon' check (status in ('brouillon', 'validée', 'retirée')),
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Un choix multiple a trois mauvaises réponses, et quatre textes différents.
  constraint quiz_questions_choices_check check (
    format <> 'choix_multiple' or (
      wrong_answer_1 is not null and wrong_answer_2 is not null and wrong_answer_3 is not null
      and lower(btrim(correct_answer)) not in (lower(btrim(wrong_answer_1)), lower(btrim(wrong_answer_2)), lower(btrim(wrong_answer_3)))
      and lower(btrim(wrong_answer_1)) not in (lower(btrim(wrong_answer_2)), lower(btrim(wrong_answer_3)))
      and lower(btrim(wrong_answer_2)) <> lower(btrim(wrong_answer_3))
    )
  ),
  -- Impossible de valider une question sans source ni explication.
  constraint quiz_questions_validated_check check (
    status <> 'validée' or (source_url is not null and explanation is not null)
  )
);
-- La même question ne peut pas être ajoutée deux fois.
create unique index if not exists quiz_questions_text_key
  on public.quiz_questions (game_type, locale, lower(btrim(question)));
create index if not exists quiz_questions_theme_idx on public.quiz_questions (theme_id);

-- Une nouvelle question est toujours un brouillon, quoi qu'on demande.
-- Modifier une question validée la remet en brouillon : elle doit être relue.
create or replace function public.quiz_questions_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'brouillon';
  elsif old.status = 'validée' and new.status = 'validée' and
    (new.game_type, new.format, new.locale, new.question, new.correct_answer, new.wrong_answer_1,
     new.wrong_answer_2, new.wrong_answer_3, new.explanation, new.source_url)
    is distinct from
    (old.game_type, old.format, old.locale, old.question, old.correct_answer, old.wrong_answer_1,
     old.wrong_answer_2, old.wrong_answer_3, old.explanation, old.source_url) then
    new.status := 'brouillon';
  end if;

  if new.status <> 'validée' then
    new.validated_at := null;
  elsif tg_op = 'UPDATE' and old.status <> 'validée' then
    new.validated_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_quiz_questions_write on public.quiz_questions;
create trigger trg_quiz_questions_write before insert or update on public.quiz_questions
  for each row execute function public.quiz_questions_before_write();

-- ---------- 3. Les 5 questions de chaque jour ----------
-- Une question déjà sortie ne peut plus être supprimée : on la passe en "retirée".
create table if not exists public.daily_questions (
  game_type text not null default 'quiz',
  locale text not null default 'fr',
  day date not null,
  position smallint not null check (position between 1 and 5),
  question_id uuid not null references public.quiz_questions(id) on delete restrict,
  primary key (game_type, locale, day, position),
  unique (game_type, locale, day, question_id)
);
create index if not exists daily_questions_question_idx on public.daily_questions (question_id, day);

-- ---------- 4. Les réponses des joueurs ----------
-- Une ligne est créée quand le serveur envoie la question. La clé primaire
-- empêche de recevoir ou de jouer deux fois la même question le même jour.
create table if not exists public.quiz_answers (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_type text not null default 'quiz',
  day date not null,
  position smallint not null check (position between 1 and 5),
  question_id uuid not null references public.quiz_questions(id) on delete restrict,
  -- L'ordre d'affichage propre à ce joueur. 0 = la bonne réponse,
  -- 1 à 3 = les mauvaises. Cette colonne n'est jamais envoyée à l'app.
  choice_order smallint[] not null check (choice_order @> '{0,1,2,3}' and cardinality(choice_order) = 4),
  served_at timestamptz not null default clock_timestamp(), -- départ du chronomètre
  answered_at timestamptz, -- vide = question en cours
  choice smallint check (choice between 0 and 3), -- place touchée par le joueur (vide = aucune)
  is_correct boolean,
  is_late boolean not null default false,
  primary key (user_id, game_type, day, position),
  check ((answered_at is null) = (is_correct is null))
);
create index if not exists quiz_answers_question_idx on public.quiz_answers (question_id);

-- ---------- 5. Fermer les quatre tables à l'app ----------
-- RLS activée, aucune règle, aucun droit : personne n'y accède depuis l'app,
-- même un administrateur. La relecture se fait dans le tableau de Supabase.
alter table public.themes          enable row level security;
alter table public.quiz_questions  enable row level security;
alter table public.daily_questions enable row level security;
alter table public.quiz_answers    enable row level security;
revoke all on public.themes, public.quiz_questions, public.daily_questions, public.quiz_answers
  from public, anon, authenticated;

-- ---------- 6. Fonctions internes (interdites à l'app) ----------

-- Donner de l'XP. Même calcul du niveau que la connexion quotidienne (fichier 01).
create or replace function public.award_xp(p_user uuid, p_amount integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.user_stats set
    xp = xp + p_amount,
    level = floor(sqrt((xp + p_amount) / 100.0))::int + 1,
    updated_at = now()
  where user_id = p_user;
  insert into public.xp_events (user_id, amount, reason) values (p_user, p_amount, p_reason);
end $$;

-- Note un appel au quiz et dit s'il est accepté : 30 par minute et par personne.
-- Important : en cas de refus, on renvoie "false" au lieu de provoquer une
-- erreur. Une erreur annulerait tout, y compris la trace de l'appel refusé.
create or replace function public.quiz_call_allowed(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  recent integer;
begin
  -- Une seule demande à la fois par personne. Ce verrou dure jusqu'à la fin
  -- de l'appel : deux réponses envoyées ensemble sont traitées l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || 'quiz', 0));

  -- Nettoyage des vieilles traces, comme dans le fichier 05.
  delete from public.rate_events where id in (
    select id from public.rate_events
    where created_at < now() - interval '1 hour'
    order by created_at limit 100
    for update skip locked
  );

  insert into public.rate_events (user_id, kind, created_at) values (p_user, 'quiz', clock_timestamp());
  select count(*) into recent from public.rate_events
  where user_id = p_user and kind = 'quiz' and created_at > clock_timestamp() - interval '1 minute';
  return recent <= 30;
end $$;

-- Tire les 5 questions du jour, une seule fois. Renvoie false s'il n'y a pas
-- assez de questions validées.
create or replace function public.ensure_daily_quiz(p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  chosen uuid[];
begin
  if exists (select 1 from public.daily_questions where game_type = 'quiz' and locale = 'fr' and day = p_day) then
    return true;
  end if;

  -- Si deux joueurs arrivent en même temps, le second attend le tirage du premier.
  perform pg_advisory_xact_lock(hashtextextended('daily_quiz', 0));
  if exists (select 1 from public.daily_questions where game_type = 'quiz' and locale = 'fr' and day = p_day) then
    return true;
  end if;

  select array_agg(picked.id) into chosen from (
    select q.id
    from public.quiz_questions q
    left join public.themes t on t.id = q.theme_id
    left join lateral (
      select max(d.day) as last_day from public.daily_questions d where d.question_id = q.id
    ) used on true
    where q.status = 'validée'
      and q.game_type = 'quiz' and q.format = 'choix_multiple' and q.locale = 'fr'
      -- Le quiz du jour est commun à tous : jamais de thème privé ou créé par un joueur.
      and (q.theme_id is null or (t.visibility = 'officiel' and t.is_active))
      -- Pas de répétition avant 30 jours.
      and (used.last_day is null or used.last_day <= p_day - 30)
    -- D'abord les questions jamais sorties, puis les plus anciennes.
    order by used.last_day nulls first, gen_random_uuid()
    limit 5
  ) picked;

  if coalesce(cardinality(chosen), 0) < 5 then return false; end if;

  insert into public.daily_questions (game_type, locale, day, position, question_id)
  select 'quiz', 'fr', p_day, c.position, c.id
  from unnest(chosen) with ordinality as c(id, position);
  return true;
end $$;

-- Le texte d'une réponse : 0 = la bonne, 1 à 3 = les mauvaises.
create or replace function public.quiz_choice_text(q public.quiz_questions, p_number integer) returns text
language sql immutable set search_path = '' as $$
  select case p_number when 0 then q.correct_answer when 1 then q.wrong_answer_1
                       when 2 then q.wrong_answer_2 when 3 then q.wrong_answer_3 end;
$$;

-- Ferme les questions dont le temps est écoulé (app fermée, réseau coupé...).
-- 20 secondes pour répondre, plus 2 secondes de marge pour le réseau.
create or replace function public.close_expired_quiz_answers(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.quiz_answers
  set answered_at = now(), is_correct = false, is_late = true
  where user_id = p_user and answered_at is null and served_at < now() - interval '22 seconds';
$$;

-- Le score d'une partie. Les bonnes réponses n'y figurent que pour les questions
-- déjà jouées : "answered_at is not null" est la condition qui les protège.
create or replace function public.quiz_summary(p_user uuid, p_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'day', p_day,
    'total', 5,
    'answered', count(*),
    'score', count(*) filter (where a.is_correct),
    'xp', 5 * count(*) filter (where a.is_correct)
          + case when count(*) filter (where a.is_correct) = 5 then 5 else 0 end,
    'finished', count(*) = 5,
    'results', coalesce(jsonb_agg(jsonb_build_object(
      'position', a.position,
      'question', q.question,
      'is_correct', a.is_correct,
      'your_answer', public.quiz_choice_text(q, a.choice_order[a.choice + 1]),
      'correct_answer', q.correct_answer
    ) order by a.position), '[]'::jsonb)
  )
  from public.quiz_answers a
  join public.quiz_questions q on q.id = a.question_id
  where a.user_id = p_user and a.game_type = 'quiz' and a.day = p_day and a.answered_at is not null;
$$;

-- ---------- 7. Fonctions appelables par l'app ----------
-- Elles répondent toujours par un "status" et ne provoquent pas d'erreur,
-- pour que chaque appel reste compté (voir quiz_call_allowed).
-- Le jour du quiz suit l'heure UTC, comme la connexion quotidienne.

-- 7a. Les thèmes actifs que j'ai le droit de voir.
create or replace function public.list_themes()
returns table (id uuid, name text, family text, type text, visibility text, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.family, t.type, t.visibility,
         coalesce(t.owner_id = (select auth.uid()), false)
  from public.themes t
  where (select auth.uid()) is not null
    and t.is_active
    and (t.visibility = 'officiel'
         or t.owner_id = (select auth.uid())
         or (t.visibility = 'public' and (t.owner_id is null or not public.is_blocked_with(t.owner_id))))
  order by t.family, t.name;
$$;

-- 7b. Où en est ma partie du jour ?
create or replace function public.quiz_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'utc')::date;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.quiz_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  if not public.ensure_daily_quiz(today) then return jsonb_build_object('status', 'no_quiz'); end if;

  perform public.close_expired_quiz_answers(me);
  return jsonb_build_object(
    'status', 'ok',
    'started', exists (select 1 from public.quiz_answers where user_id = me and game_type = 'quiz' and day = today)
  ) || public.quiz_summary(me, today);
end $$;

-- 7c. Ma prochaine question, sans la bonne réponse.
-- Redemander une question en cours renvoie la même, dans le même ordre, avec
-- le temps qui reste : le chronomètre ne repart jamais.
create or replace function public.next_quiz_question() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'utc')::date;
  current_answer public.quiz_answers%rowtype;
  q public.quiz_questions%rowtype;
  next_position integer;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.quiz_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  if not public.ensure_daily_quiz(today) then return jsonb_build_object('status', 'no_quiz'); end if;

  perform public.close_expired_quiz_answers(me);
  select * into current_answer from public.quiz_answers
  where user_id = me and game_type = 'quiz' and day = today and answered_at is null;

  if not found then
    select count(*) + 1 into next_position from public.quiz_answers
    where user_id = me and game_type = 'quiz' and day = today;
    if next_position > 5 then return jsonb_build_object('status', 'finished') || public.quiz_summary(me, today); end if;

    -- Commencer le quiz valide aussi la connexion du jour : une seule série.
    if next_position = 1 then perform public.checkin(); end if;

    insert into public.quiz_answers (user_id, day, position, question_id, choice_order)
    select me, today, next_position, d.question_id,
           array(select n::smallint from generate_series(0, 3) n order by gen_random_uuid())
    from public.daily_questions d
    where d.game_type = 'quiz' and d.locale = 'fr' and d.day = today and d.position = next_position
    returning * into current_answer;
  end if;

  select * into q from public.quiz_questions where id = current_answer.question_id;
  return jsonb_build_object(
    'status', 'question',
    'day', today,
    'position', current_answer.position,
    'total', 5,
    'question', q.question,
    'choices', (select jsonb_agg(public.quiz_choice_text(q, o.n) order by o.place)
                from unnest(current_answer.choice_order) with ordinality as o(n, place)),
    'seconds_total', 20,
    'seconds_left', greatest(0, round(20 - extract(epoch from clock_timestamp() - current_answer.served_at), 1))
  );
end $$;

-- 7d. Ma réponse. p_choice = la place touchée (0 à 3), ou null si le temps est
-- écoulé. La première réponse est définitive. C'est seulement ici que la bonne
-- réponse est envoyée à l'app.
create or replace function public.answer_quiz(p_day date, p_position integer, p_choice integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  a public.quiz_answers%rowtype;
  q public.quiz_questions%rowtype;
  first_time boolean;
  late boolean;
  gained integer := 0;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.quiz_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  if p_choice is not null and p_choice not between 0 and 3 then return jsonb_build_object('status', 'invalid'); end if;

  select * into a from public.quiz_answers
  where user_id = me and game_type = 'quiz' and day = p_day and position = p_position
  for update;
  -- On ne peut répondre qu'à une question déjà reçue.
  if not found then return jsonb_build_object('status', 'not_served'); end if;

  first_time := a.answered_at is null;
  if first_time then
    late := now() - a.served_at > interval '22 seconds';
    update public.quiz_answers set
      answered_at = now(),
      choice = p_choice,
      is_late = late or p_choice is null,
      is_correct = coalesce(not late and choice_order[p_choice + 1] = 0, false)
    where user_id = me and game_type = 'quiz' and day = p_day and position = p_position
    returning * into a;

    if a.is_correct then
      gained := 5;
      -- Bonus si les 5 réponses sont justes : 30 XP au maximum par jour.
      if (select count(*) from public.quiz_answers
          where user_id = me and game_type = 'quiz' and day = p_day and is_correct) = 5 then
        gained := 10;
      end if;
      perform public.award_xp(me, gained, 'daily_quiz');
    end if;
  end if;

  select * into q from public.quiz_questions where id = a.question_id;
  return jsonb_build_object(
    'status', case when first_time then 'answered' else 'already_answered' end,
    'position', a.position,
    'choice', a.choice,
    'is_correct', a.is_correct,
    'is_late', a.is_late,
    'correct_choice', array_position(a.choice_order, 0::smallint) - 1,
    'explanation', q.explanation,
    'xp_gained', gained,
    'finished', a.position = 5
  );
end $$;

-- ---------- 8. Droits : le strict minimum ----------
-- On retire tout à tout le monde, puis on ouvre quatre fonctions aux connectés.
revoke execute on function
  public.quiz_questions_before_write(), public.award_xp(uuid, integer, text),
  public.quiz_call_allowed(uuid), public.ensure_daily_quiz(date),
  public.quiz_choice_text(public.quiz_questions, integer), public.close_expired_quiz_answers(uuid),
  public.quiz_summary(uuid, date), public.list_themes(), public.quiz_status(),
  public.next_quiz_question(), public.answer_quiz(date, integer, integer)
  from public, anon, authenticated;

grant execute on function
  public.list_themes(), public.quiz_status(), public.next_quiz_question(),
  public.answer_quiz(date, integer, integer)
  to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : ces requêtes ne changent rien)
-- Supabase affiche seulement le résultat de la dernière requête : après
-- Run, tu verras donc le résumé (vérification B).
-- =====================================================================

-- ---------- A. Combien de questions par statut ? ----------
-- Juste après ce fichier : aucune ligne, la banque est vide.
select status, count(*) as questions from public.quiz_questions group by status order by status;

-- ---------- B. Résumé ----------
-- Attendu : "OK" sur les six lignes.
with quiz_tables(name) as (
  values ('public.themes'), ('public.quiz_questions'), ('public.daily_questions'), ('public.quiz_answers')
), app_functions(name) as (
  values ('public.list_themes()'), ('public.quiz_status()'), ('public.next_quiz_question()'),
         ('public.answer_quiz(date,integer,integer)')
), internal_functions(name) as (
  values ('public.quiz_questions_before_write()'), ('public.award_xp(uuid,integer,text)'),
         ('public.quiz_call_allowed(uuid)'), ('public.ensure_daily_quiz(date)'),
         ('public.quiz_choice_text(public.quiz_questions,integer)'),
         ('public.close_expired_quiz_answers(uuid)'), ('public.quiz_summary(uuid,date)')
)
select '1. Les quatre tables sont protégées par la RLS, sans aucune règle' as controle,
       case when (select bool_and(c.relrowsecurity) from quiz_tables t join pg_class c on c.oid = t.name::regclass)
             and not exists (select 1 from pg_policy p join quiz_tables t on p.polrelid = t.name::regclass)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app ne peut ni lire ni modifier ces tables',
       case when not exists (
              select 1 from quiz_tables t
              cross join (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.name, d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, t.name, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. Les quatre fonctions du quiz sont ouvertes aux connectés seulement',
       case when (select bool_and(has_function_privilege('authenticated', name, 'execute')
                                  and not has_function_privilege('anon', name, 'execute')) from app_functions)
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les fonctions internes (XP, tirage...) sont interdites à l''app',
       case when (select bool_and(not has_function_privilege('authenticated', name, 'execute')
                                  and not has_function_privilege('anon', name, 'execute')) from internal_functions)
            then 'OK' else 'PROBLÈME' end
union all
select '5. Toutes ces fonctions ont un search_path fixe',
       case when (select bool_and(coalesce(p.proconfig::text like '%search_path=%', false))
                  from (select name from app_functions union all select name from internal_functions) f
                  join pg_proc p on p.oid = f.name::regprocedure)
            then 'OK' else 'PROBLÈME' end
union all
select '6. Aucune question n''est validée sans source ni explication',
       case when not exists (select 1 from public.quiz_questions
                             where status = 'validée' and (source_url is null or explanation is null))
            then 'OK' else 'PROBLÈME' end
order by controle;
