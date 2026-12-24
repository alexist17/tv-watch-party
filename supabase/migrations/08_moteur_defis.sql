-- =====================================================================
-- TV WATCH PARTY - Schéma partie 8 : le moteur de défis
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 07.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
--
-- Ce qu'il fait :
--   * un calendrier : un défi commun par jour, choisi par le serveur ;
--   * un moteur commun à tous les jeux : manches, chronomètre, score sur 1000 ;
--   * un plafond de 30 XP par jour, tous jeux confondus ;
--   * le quiz devient le premier jeu de ce moteur.
--
-- Ce qu'il ne fait PAS :
--   * il ne supprime aucune table et aucune donnée. Les parties de quiz déjà
--     jouées sont COPIÉES ; les anciennes tables restent telles quelles ;
--   * il n'ajoute et ne valide aucune question.
--
-- Il ferme les anciennes fonctions du quiz à l'app (partie 9), sinon on
-- pourrait jouer deux fois. Ne plus relancer le fichier 07 : il les rouvrirait.
-- =====================================================================

begin;

-- ---------- 1. Les jeux ----------
-- Une ligne par jeu. Ajouter un jeu = une ligne ici, plus cinq fonctions
-- nommées arena_<jeu>_draw, _shuffle, _view, _grade et _reveal (voir partie 6).
-- Rien d'autre dans ce fichier n'est à refaire.
create table if not exists public.arena_formats (
  id text primary key check (id ~ '^[a-z]{2,20}$'),
  is_active boolean not null default true,
  daily_rounds smallint not null check (daily_rounds between 1 and 20), -- manches du défi commun
  seconds smallint not null check (seconds between 5 and 180),          -- temps par manche
  created_at timestamptz not null default now()
);
insert into public.arena_formats (id, daily_rounds, seconds) values ('quiz', 5, 20)
on conflict (id) do nothing;

-- ---------- 2. Le calendrier ----------
-- Un seul défi commun par jour et par langue.
create table if not exists public.arena_challenges (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'commun' check (scope in ('commun')), -- les ligues viendront plus tard
  day date not null,
  locale text not null default 'fr' check (locale ~ '^[a-z]{2}$'),
  format text not null references public.arena_formats(id),
  created_at timestamptz not null default now()
);
create unique index if not exists arena_challenges_common_key
  on public.arena_challenges (day, locale) where scope = 'commun';

-- ---------- 3. Le contenu de chaque défi ----------
-- "set_no" = le numéro du paquet de manches : une 2e tentative aura un autre paquet.
create table if not exists public.arena_rounds (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.arena_challenges(id) on delete cascade,
  set_no smallint not null default 1 check (set_no between 1 and 3),
  position smallint not null check (position between 1 and 20),
  question_id uuid references public.quiz_questions(id) on delete restrict, -- pour le quiz
  unique (challenge_id, set_no, position)
);
create index if not exists arena_rounds_question_idx on public.arena_rounds (question_id);

-- ---------- 4. Les parties et les réponses ----------
-- mode : "classe" compte ; "entrainement" et "bonus" ne donneront jamais ni
-- point ni XP. Seul "classe" est utilisé pour l'instant.
create table if not exists public.arena_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge_id uuid not null references public.arena_challenges(id) on delete cascade,
  mode text not null default 'classe' check (mode in ('classe', 'entrainement', 'bonus')),
  attempt_no smallint not null default 1 check (attempt_no >= 1),
  started_at timestamptz not null default now(),
  finished_at timestamptz, -- vide = partie en cours
  score smallint not null default 0 check (score between 0 and 1000),
  correct_count smallint not null default 0,
  time_ms integer not null default 0, -- temps total, pour départager les égalités
  xp smallint not null default 0 check (xp between 0 and 30),
  unique (user_id, challenge_id, mode, attempt_no) -- impossible de rejouer la même tentative
);
create index if not exists arena_attempts_challenge_idx on public.arena_attempts (challenge_id, mode);

create table if not exists public.arena_answers (
  attempt_id uuid not null references public.arena_attempts(id) on delete cascade,
  position smallint not null,
  round_id uuid not null references public.arena_rounds(id) on delete cascade,
  -- L'ordre d'affichage propre à ce joueur. Jamais envoyé à l'app.
  item_order smallint[] not null,
  served_at timestamptz not null default clock_timestamp(), -- départ du chronomètre
  answered_at timestamptz, -- vide = manche en cours
  response jsonb,          -- vide = pas de réponse
  is_correct boolean,
  is_late boolean not null default false,
  points smallint not null default 0 check (points between 0 and 1000),
  accuracy numeric not null default 0 check (accuracy between 0 and 1), -- 1 = tout juste
  time_ms integer,
  primary key (attempt_id, position), -- une manche n'est livrée et jouée qu'une fois
  check ((answered_at is null) = (is_correct is null))
);
create index if not exists arena_answers_round_idx on public.arena_answers (round_id);

-- L'XP gagné chaque jour dans les défis. La base refuse de dépasser 30.
create table if not exists public.arena_daily_xp (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  xp smallint not null default 0 check (xp between 0 and 30),
  primary key (user_id, day)
);

-- RLS activée, aucune règle, aucun droit : l'app n'accède à aucune table.
alter table public.arena_formats    enable row level security;
alter table public.arena_challenges enable row level security;
alter table public.arena_rounds     enable row level security;
alter table public.arena_attempts   enable row level security;
alter table public.arena_answers    enable row level security;
alter table public.arena_daily_xp   enable row level security;
revoke all on public.arena_formats, public.arena_challenges, public.arena_rounds,
  public.arena_attempts, public.arena_answers, public.arena_daily_xp
  from public, anon, authenticated;

-- ---------- 5. Règles communes à tous les jeux (interdites à l'app) ----------

-- 30 appels par minute et par personne, tous jeux confondus. Un appel refusé
-- compte aussi : on renvoie "false" au lieu d'une erreur, qui annulerait sa trace.
create or replace function public.arena_call_allowed(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  recent integer;
begin
  -- Une seule demande à la fois par personne, jusqu'à la fin de l'appel.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || 'arena', 0));

  delete from public.rate_events where id in (
    select id from public.rate_events
    where created_at < now() - interval '1 hour'
    order by created_at limit 100
    for update skip locked
  );

  insert into public.rate_events (user_id, kind, created_at) values (p_user, 'arena', clock_timestamp());
  select count(*) into recent from public.rate_events
  where user_id = p_user and kind = 'arena' and created_at > clock_timestamp() - interval '1 minute';
  return recent <= 30;
end $$;

-- Les points d'une manche. Le total d'une partie parfaite et rapide est 1000.
-- La part de vitesse est assez petite pour qu'une bonne réponse de plus vaille
-- toujours mieux que la vitesse. Quiz à 5 questions : 167 pour la réponse,
-- 33 au maximum pour la vitesse (tout, si on répond en 2 secondes ou moins).
create or replace function public.arena_points(p_accuracy numeric, p_time_ms integer, p_seconds integer, p_rounds integer)
returns integer
language sql immutable set search_path = '' as $$
  select (floor(p_accuracy * (share - speed)) + floor(p_accuracy * speed * least(1, greatest(0,
           (p_seconds * 1000 - p_time_ms) / ((p_seconds - 2) * 1000.0)))))::integer
  from (select 1000 / p_rounds as share, (1000 / p_rounds) / (p_rounds + 1) as speed) as parts;
$$;

-- Donne l'XP d'un défi sans jamais dépasser 30 par jour. Renvoie l'XP vraiment donné.
create or replace function public.arena_grant_xp(p_user uuid, p_day date, p_amount integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  already integer;
  given integer;
begin
  insert into public.arena_daily_xp (user_id, day) values (p_user, p_day) on conflict do nothing;
  select xp into already from public.arena_daily_xp where user_id = p_user and day = p_day for update;
  given := greatest(0, least(p_amount, 30 - already));
  if given > 0 then
    update public.arena_daily_xp set xp = xp + given where user_id = p_user and day = p_day;
    perform public.award_xp(p_user, given, 'daily_challenge');
  end if;
  return given;
end $$;

-- Recalcule le total d'une partie à partir de ses réponses.
create or replace function public.arena_refresh_attempt(p_attempt uuid) returns void
language sql security definer set search_path = '' as $$
  update public.arena_attempts t set
    score = s.score, correct_count = s.correct, time_ms = s.time_ms,
    finished_at = case when s.answered = s.total then coalesce(t.finished_at, s.last_answer) end
  from (
    select coalesce(sum(a.points), 0) as score,
           count(*) filter (where a.is_correct) as correct,
           coalesce(sum(a.time_ms), 0) as time_ms,
           count(a.answered_at) as answered,
           max(a.answered_at) as last_answer,
           (select count(*) from public.arena_rounds r
            join public.arena_attempts x on x.challenge_id = r.challenge_id and x.attempt_no = r.set_no
            where x.id = p_attempt) as total
    from public.arena_answers a where a.attempt_id = p_attempt
  ) s
  where t.id = p_attempt;
$$;

-- Ferme les manches dont le temps est écoulé (app fermée, réseau coupé...).
-- 2 secondes de marge pour le réseau. Une manche perdue compte le temps entier.
create or replace function public.arena_close_expired(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  closed uuid;
begin
  for closed in
    update public.arena_answers a
    set answered_at = now(), is_correct = false, is_late = true, time_ms = f.seconds * 1000
    from public.arena_attempts t
    join public.arena_challenges c on c.id = t.challenge_id
    join public.arena_formats f on f.id = c.format
    where t.id = a.attempt_id and t.user_id = p_user and a.answered_at is null
      and a.served_at < now() - make_interval(secs => f.seconds + 2)
    returning a.attempt_id
  loop
    perform public.arena_refresh_attempt(closed);
  end loop;
end $$;

-- Choisit le défi commun du jour, une seule fois. Renvoie null si aucun jeu
-- n'a assez de contenu validé : on réessaiera au prochain appel.
create or replace function public.arena_ensure_daily(p_day date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  challenge uuid;
  candidate record;
  drawn boolean;
begin
  select id into challenge from public.arena_challenges where scope = 'commun' and day = p_day and locale = 'fr';
  if found then return challenge; end if;

  -- Si deux joueurs arrivent en même temps, le second attend le tirage du premier.
  perform pg_advisory_xact_lock(hashtextextended('arena_daily', 0));
  select id into challenge from public.arena_challenges where scope = 'commun' and day = p_day and locale = 'fr';
  if found then return challenge; end if;

  for candidate in
    select f.id, f.daily_rounds
    from public.arena_formats f
    left join lateral (
      select max(c.day) as last_day from public.arena_challenges c
      where c.scope = 'commun' and c.locale = 'fr' and c.format = f.id and c.day < p_day
    ) used on true
    where f.is_active
    -- Le jeu d'hier passe en dernier : il ne revient que si aucun autre n'est prêt.
    -- Ensuite, d'abord le jeu qui n'est pas sorti depuis le plus longtemps.
    order by (used.last_day is not distinct from p_day - 1), used.last_day nulls first, gen_random_uuid()
  loop
    insert into public.arena_challenges (day, format) values (p_day, candidate.id) returning id into challenge;
    execute format('select public.%I($1, $2, $3, $4)', 'arena_' || candidate.id || '_draw')
      into drawn using challenge, 1, candidate.daily_rounds::integer, p_day;
    if drawn then return challenge; end if;
    delete from public.arena_challenges where id = challenge; -- pas assez de contenu : jeu suivant
  end loop;
  return null;
end $$;

-- Ai-je le droit de jouer ce défi ? Pour l'instant : le défi commun d'aujourd'hui.
create or replace function public.arena_can_play(p_user uuid, p_challenge uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.arena_challenges
    where id = p_challenge and scope = 'commun' and day = (now() at time zone 'utc')::date
  );
$$;

-- Le bilan d'une partie. Les solutions n'y figurent que pour les manches déjà
-- jouées : "answered_at is not null" est la condition qui les protège.
create or replace function public.arena_summary(p_user uuid, p_challenge uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  challenge public.arena_challenges%rowtype;
  attempt public.arena_attempts%rowtype;
  answer record;
  reveal jsonb;
  results jsonb := '[]'::jsonb;
begin
  select * into challenge from public.arena_challenges where id = p_challenge;
  select * into attempt from public.arena_attempts
  where user_id = p_user and challenge_id = p_challenge and mode = 'classe' and attempt_no = 1;

  for answer in
    select a.* from public.arena_answers a
    where a.attempt_id = attempt.id and a.answered_at is not null
    order by a.position
  loop
    execute format('select public.%I($1, $2, $3)', 'arena_' || challenge.format || '_reveal')
      into reveal using answer.round_id, answer.item_order, answer.response;
    results := results || jsonb_build_array(reveal || jsonb_build_object(
      'position', answer.position, 'is_correct', answer.is_correct, 'points', answer.points));
  end loop;

  return jsonb_build_object(
    'challenge_id', p_challenge,
    'day', challenge.day,
    'format', challenge.format,
    'total', (select count(*) from public.arena_rounds where challenge_id = p_challenge and set_no = 1),
    'seconds', (select seconds from public.arena_formats where id = challenge.format),
    'started', attempt.id is not null,
    'answered', jsonb_array_length(results),
    'correct', coalesce(attempt.correct_count, 0),
    'score', coalesce(attempt.score, 0),
    'time_ms', coalesce(attempt.time_ms, 0),
    'xp', coalesce(attempt.xp, 0),
    'finished', attempt.finished_at is not null,
    'results', results
  );
end $$;

-- ---------- 6. Le quiz, premier jeu du moteur (interdit à l'app) ----------
-- Chaque jeu fournit ces cinq fonctions :
--   draw    : tire les manches (false s'il manque du contenu validé)
--   shuffle : mélange les éléments pour un joueur
--   view    : ce que l'app reçoit AVANT la réponse, sans la solution
--   grade   : note la réponse de 0 à 1 (null si elle est mal écrite)
--   reveal  : la solution, envoyée seulement APRÈS la réponse

create or replace function public.arena_quiz_draw(p_challenge uuid, p_set integer, p_rounds integer, p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  chosen uuid[];
begin
  select array_agg(picked.id) into chosen from (
    select q.id
    from public.quiz_questions q
    left join public.themes t on t.id = q.theme_id
    left join lateral (
      select max(c.day) as last_day
      from public.arena_rounds r join public.arena_challenges c on c.id = r.challenge_id
      where r.question_id = q.id and c.scope = 'commun'
    ) used on true
    where q.status = 'validée'
      and q.game_type = 'quiz' and q.format = 'choix_multiple' and q.locale = 'fr'
      -- Le défi commun n'utilise jamais un thème privé ou créé par un joueur.
      and (q.theme_id is null or (t.visibility = 'officiel' and t.is_active))
      -- Pas de répétition avant 30 jours.
      and (used.last_day is null or used.last_day <= p_day - 30)
    order by used.last_day nulls first, gen_random_uuid()
    limit p_rounds
  ) picked;

  if coalesce(cardinality(chosen), 0) < p_rounds then return false; end if;
  insert into public.arena_rounds (challenge_id, set_no, position, question_id)
  select p_challenge, p_set, c.position, c.id from unnest(chosen) with ordinality as c(id, position);
  return true;
end $$;

-- 0 = la bonne réponse, 1 à 3 = les mauvaises, dans un ordre tiré au sort.
create or replace function public.arena_quiz_shuffle(p_round uuid) returns smallint[]
language sql volatile set search_path = '' as $$
  select array(select n::smallint from generate_series(0, 3) n order by gen_random_uuid());
$$;

create or replace function public.arena_quiz_view(p_round uuid, p_order smallint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'question', q.question,
    'choices', (select jsonb_agg(public.quiz_choice_text(q, o.n) order by o.place)
                from unnest(p_order) with ordinality as o(n, place)))
  from public.arena_rounds r join public.quiz_questions q on q.id = r.question_id
  where r.id = p_round;
$$;

-- Réponse attendue : {"choice": 0 à 3}, et rien d'autre.
create or replace function public.arena_quiz_grade(p_round uuid, p_order smallint[], p_response jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_response = '{"choice": 0}' or p_response = '{"choice": 1}'
      or p_response = '{"choice": 2}' or p_response = '{"choice": 3}'
    then case when p_order[(p_response ->> 'choice')::numeric::integer + 1] = 0 then 1 else 0 end
  end;
$$;

create or replace function public.arena_quiz_reveal(p_round uuid, p_order smallint[], p_response jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'question', q.question,
    'choice', p_response -> 'choice',
    'your_answer', public.quiz_choice_text(q, p_order[(p_response ->> 'choice')::numeric::integer + 1]),
    'correct_choice', array_position(p_order, 0::smallint) - 1,
    'correct_answer', q.correct_answer,
    'explanation', q.explanation)
  from public.arena_rounds r join public.quiz_questions q on q.id = r.question_id
  where r.id = p_round;
$$;

-- ---------- 7. Fonctions appelables par l'app ----------
-- Elles répondent toujours par un "status" et ne provoquent pas d'erreur, pour
-- que chaque appel reste compté. Le jour suit l'heure UTC, comme le check-in.

-- 7a. Le défi du jour : quel jeu, et où en est ma partie ?
create or replace function public.daily_challenge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  challenge uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.arena_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  challenge := public.arena_ensure_daily((now() at time zone 'utc')::date);
  if challenge is null then return jsonb_build_object('status', 'no_challenge'); end if;

  perform public.arena_close_expired(me);
  return jsonb_build_object('status', 'ok') || public.arena_summary(me, challenge);
end $$;

-- 7b. Ma prochaine manche, sans la solution. Redemander une manche en cours
-- renvoie la même, avec le temps qui reste : le chronomètre ne repart jamais.
create or replace function public.next_round(p_challenge uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  challenge public.arena_challenges%rowtype;
  rules public.arena_formats%rowtype;
  attempt uuid;
  current_answer public.arena_answers%rowtype;
  total integer;
  next_position integer;
  next_round_id uuid;
  shuffled smallint[];
  view jsonb;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.arena_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  if not public.arena_can_play(me, p_challenge) then return jsonb_build_object('status', 'not_available'); end if;

  select * into challenge from public.arena_challenges where id = p_challenge;
  select * into rules from public.arena_formats where id = challenge.format;
  select count(*) into total from public.arena_rounds where challenge_id = p_challenge and set_no = 1;

  perform public.arena_close_expired(me);
  select id into attempt from public.arena_attempts
  where user_id = me and challenge_id = p_challenge and mode = 'classe' and attempt_no = 1;
  if attempt is null then
    -- Commencer un défi, quel que soit le jeu, valide la connexion du jour.
    perform public.checkin();
    insert into public.arena_attempts (user_id, challenge_id) values (me, p_challenge) returning id into attempt;
  end if;

  select * into current_answer from public.arena_answers where attempt_id = attempt and answered_at is null;
  if not found then
    select count(*) + 1 into next_position from public.arena_answers where attempt_id = attempt;
    if next_position > total then
      return jsonb_build_object('status', 'finished') || public.arena_summary(me, p_challenge);
    end if;
    select id into next_round_id from public.arena_rounds
    where challenge_id = p_challenge and set_no = 1 and position = next_position;
    execute format('select public.%I($1)', 'arena_' || rules.id || '_shuffle') into shuffled using next_round_id;
    insert into public.arena_answers (attempt_id, position, round_id, item_order)
    values (attempt, next_position, next_round_id, shuffled)
    returning * into current_answer;
  end if;

  execute format('select public.%I($1, $2)', 'arena_' || rules.id || '_view')
    into view using current_answer.round_id, current_answer.item_order;
  return jsonb_build_object(
    'status', 'round',
    'challenge_id', p_challenge,
    'format', rules.id,
    'position', current_answer.position,
    'total', total,
    'seconds_total', rules.seconds,
    'seconds_left', greatest(0, round(rules.seconds - extract(epoch from clock_timestamp() - current_answer.served_at), 1)),
    'view', view
  );
end $$;

-- 7c. Ma réponse, ou null si le temps est écoulé. La première est définitive.
-- C'est seulement ici que la solution est envoyée à l'app.
create or replace function public.answer_round(p_challenge uuid, p_position integer, p_response jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  challenge public.arena_challenges%rowtype;
  rules public.arena_formats%rowtype;
  attempt public.arena_attempts%rowtype;
  a public.arena_answers%rowtype;
  answered boolean := p_response is not null and p_response <> 'null'::jsonb;
  total integer;
  grade numeric := 0;
  late boolean;
  elapsed integer;
  first_time boolean;
  gained integer := 0;
  deserved integer;
  reveal jsonb;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.arena_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;

  -- On ne peut répondre qu'à une manche déjà reçue, dans sa propre partie.
  select * into attempt from public.arena_attempts
  where user_id = me and challenge_id = p_challenge and mode = 'classe' and attempt_no = 1;
  select * into a from public.arena_answers where attempt_id = attempt.id and position = p_position for update;
  if not found then return jsonb_build_object('status', 'not_served'); end if;

  select * into challenge from public.arena_challenges where id = p_challenge;
  select * into rules from public.arena_formats where id = challenge.format;
  select count(*) into total from public.arena_rounds where challenge_id = p_challenge and set_no = 1;

  first_time := a.answered_at is null;
  if first_time then
    if answered then
      execute format('select public.%I($1, $2, $3)', 'arena_' || rules.id || '_grade')
        into grade using a.round_id, a.item_order, p_response;
      if grade is null then return jsonb_build_object('status', 'invalid'); end if;
    end if;

    late := not answered or now() - a.served_at > make_interval(secs => rules.seconds + 2);
    if late then grade := 0; end if;
    elapsed := case when late then rules.seconds * 1000
      else least(rules.seconds * 1000, greatest(0, extract(epoch from now() - a.served_at) * 1000))::integer end;

    update public.arena_answers set
      answered_at = now(),
      response = case when answered then p_response end,
      is_correct = grade = 1,
      is_late = late,
      accuracy = grade,
      time_ms = elapsed,
      points = public.arena_points(grade, elapsed, rules.seconds, total)
    where attempt_id = attempt.id and position = p_position
    returning * into a;
    perform public.arena_refresh_attempt(attempt.id);

    -- XP : 25 répartis sur les manches, plus 5 si tout est juste. Quiz : 5 par bonne réponse.
    select floor(25 * sum(accuracy) / total) + case when sum(accuracy) = total then 5 else 0 end
    into deserved from public.arena_answers where attempt_id = attempt.id;
    if deserved > attempt.xp then
      gained := public.arena_grant_xp(me, challenge.day, deserved - attempt.xp);
      update public.arena_attempts set xp = xp + gained where id = attempt.id;
    end if;
  end if;

  execute format('select public.%I($1, $2, $3)', 'arena_' || rules.id || '_reveal')
    into reveal using a.round_id, a.item_order, a.response;
  return jsonb_build_object(
    'status', case when first_time then 'answered' else 'already_answered' end,
    'position', a.position,
    'is_correct', a.is_correct,
    'is_late', a.is_late,
    'points', a.points,
    'xp_gained', gained,
    'finished', a.position = total,
    'reveal', reveal
  );
end $$;

-- ---------- 8. Copier les parties de quiz déjà jouées ----------
-- Rien n'est effacé ni modifié dans les anciennes tables. Relancer le fichier
-- ne copie rien deux fois et ne touche pas aux parties jouées depuis.

insert into public.arena_challenges (day, locale, format)
select distinct day, locale, 'quiz' from public.daily_questions
on conflict do nothing;

insert into public.arena_rounds (challenge_id, set_no, position, question_id)
select c.id, 1, d.position, d.question_id
from public.daily_questions d
join public.arena_challenges c on c.scope = 'commun' and c.day = d.day and c.locale = d.locale and c.format = 'quiz'
on conflict do nothing;

insert into public.arena_attempts (user_id, challenge_id, started_at, xp)
select q.user_id, c.id, min(q.served_at),
       5 * count(*) filter (where q.is_correct) + case when count(*) filter (where q.is_correct) = 5 then 5 else 0 end
from public.quiz_answers q
join public.arena_challenges c on c.scope = 'commun' and c.day = q.day and c.locale = 'fr' and c.format = 'quiz'
group by q.user_id, c.id
on conflict do nothing;

insert into public.arena_answers
  (attempt_id, position, round_id, item_order, served_at, answered_at, response, is_correct, is_late, accuracy, time_ms, points)
select t.id, q.position, r.id, q.choice_order, q.served_at, q.answered_at,
       case when q.choice is not null then jsonb_build_object('choice', q.choice) end,
       q.is_correct, q.is_late, case when q.is_correct then 1 else 0 end, played.time_ms,
       case when q.is_correct then public.arena_points(1, played.time_ms, 20, 5) else 0 end
from public.quiz_answers q
join public.arena_challenges c on c.scope = 'commun' and c.day = q.day and c.locale = 'fr' and c.format = 'quiz'
join public.arena_rounds r on r.challenge_id = c.id and r.set_no = 1 and r.position = q.position
join public.arena_attempts t on t.user_id = q.user_id and t.challenge_id = c.id and t.mode = 'classe' and t.attempt_no = 1
cross join lateral (
  select case when q.answered_at is null then null when q.is_late then 20000
              else least(20000, greatest(0, extract(epoch from q.answered_at - q.served_at) * 1000))::integer end as time_ms
) played
on conflict do nothing;

insert into public.arena_daily_xp (user_id, day, xp)
select t.user_id, c.day, t.xp from public.arena_attempts t join public.arena_challenges c on c.id = t.challenge_id
where t.mode = 'classe' and t.attempt_no = 1 and c.scope = 'commun'
on conflict do nothing;

do $$
declare
  copied uuid;
begin
  for copied in select id from public.arena_attempts loop
    perform public.arena_refresh_attempt(copied);
  end loop;
end $$;

-- ---------- 9. Droits : le strict minimum ----------
revoke execute on function
  public.arena_call_allowed(uuid), public.arena_points(numeric, integer, integer, integer),
  public.arena_grant_xp(uuid, date, integer), public.arena_refresh_attempt(uuid),
  public.arena_close_expired(uuid), public.arena_ensure_daily(date), public.arena_can_play(uuid, uuid),
  public.arena_summary(uuid, uuid), public.arena_quiz_draw(uuid, integer, integer, date),
  public.arena_quiz_shuffle(uuid), public.arena_quiz_view(uuid, smallint[]),
  public.arena_quiz_grade(uuid, smallint[], jsonb), public.arena_quiz_reveal(uuid, smallint[], jsonb),
  public.daily_challenge(), public.next_round(uuid), public.answer_round(uuid, integer, jsonb)
  from public, anon, authenticated;

grant execute on function public.daily_challenge(), public.next_round(uuid), public.answer_round(uuid, integer, jsonb)
  to authenticated;

-- Les anciennes fonctions du quiz sont fermées à l'app, mais pas supprimées.
revoke execute on function public.quiz_status(), public.next_quiz_question(), public.answer_quiz(date, integer, integer)
  from public, anon, authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : ces requêtes ne changent rien)
-- Supabase affiche seulement le résultat de la dernière requête : après
-- Run, tu verras donc le résumé (vérification C).
-- =====================================================================

-- ---------- A. Les parties copiées ----------
-- Attendu : tes parties de quiz, avec le bon nombre de bonnes réponses.
select c.day, p.username, t.correct_count as bonnes_reponses, t.score, t.xp, t.finished_at is not null as terminee
from public.arena_attempts t
join public.arena_challenges c on c.id = t.challenge_id
join public.profiles p on p.id = t.user_id
order by c.day desc, p.username;

-- ---------- B. Les réponses copiées sont bien notées ----------
-- On note à nouveau chaque réponse du quiz et on compare. Attendu : 0.
-- Pour voir ce nombre, sélectionne ces trois lignes puis Run. Le même contrôle
-- est refait à la ligne 8 du résumé. À lancer tant que le quiz est le seul jeu.
select count(*) as incoherences from public.arena_answers
where response is not null and not is_late
  and (public.arena_quiz_grade(round_id, item_order, response) = 1) is distinct from is_correct;

-- ---------- C. Résumé ----------
-- Attendu : "OK" sur les huit lignes.
with arena_tables as (
  select c.oid, c.relrowsecurity from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'arena\_%'
), app_functions(name) as (
  values ('public.daily_challenge()'), ('public.next_round(uuid)'), ('public.answer_round(uuid,integer,jsonb)')
), closed_functions as (
  select p.oid, p.proconfig from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'arena\_%' or p.proname in ('quiz_status', 'next_quiz_question', 'answer_quiz', 'award_xp'))
)
select '1. Les tables du moteur sont protégées par la RLS, sans aucune règle' as controle,
       case when (select count(*) >= 6 and bool_and(relrowsecurity) from arena_tables)
             and not exists (select 1 from pg_policy p join arena_tables t on t.oid = p.polrelid)
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app ne peut ni lire ni modifier ces tables',
       case when not exists (
              select 1 from arena_tables t
              cross join (values ('anon'), ('authenticated')) as r(name)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as d(name)
              where has_table_privilege(r.name, t.oid, d.name)
                 or (d.name in ('select', 'insert', 'update') and has_any_column_privilege(r.name, t.oid, d.name)))
            then 'OK' else 'PROBLÈME' end
union all
select '3. Les trois fonctions du défi sont ouvertes aux connectés seulement',
       case when (select bool_and(has_function_privilege('authenticated', name, 'execute')
                                  and not has_function_privilege('anon', name, 'execute')) from app_functions)
            then 'OK' else 'PROBLÈME' end
union all
select '4. Fonctions internes et ancien quiz interdits à l''app',
       case when (select bool_and(not has_function_privilege('authenticated', oid, 'execute')
                                  and not has_function_privilege('anon', oid, 'execute')) from closed_functions)
            then 'OK' else 'PROBLÈME' end
union all
select '5. Toutes ces fonctions ont un search_path fixe',
       case when (select bool_and(coalesce(proconfig::text like '%search_path=%', false)) from (
                    select proconfig from closed_functions
                    union all select p.proconfig from app_functions f join pg_proc p on p.oid = f.name::regprocedure) x)
            then 'OK' else 'PROBLÈME' end
union all
select '6. Toutes les réponses de l''ancien quiz ont été copiées',
       case when not exists (
              select 1 from public.quiz_answers q where not exists (
                select 1 from public.arena_answers a
                join public.arena_attempts t on t.id = a.attempt_id
                join public.arena_challenges c on c.id = t.challenge_id
                where t.user_id = q.user_id and c.day = q.day and a.position = q.position))
            then 'OK' else 'PROBLÈME' end
union all
select '7. Personne ne dépasse 30 XP de défi par jour',
       case when not exists (select 1 from public.arena_daily_xp where xp > 30) then 'OK' else 'PROBLÈME' end
union all
select '8. Chaque réponse du quiz est notée correctement (0 incohérence)',
       case when not exists (
              select 1 from public.arena_answers a
              join public.arena_attempts t on t.id = a.attempt_id
              join public.arena_challenges c on c.id = t.challenge_id
              where c.format = 'quiz' and a.response is not null and not a.is_late
                and (public.arena_quiz_grade(a.round_id, a.item_order, a.response) = 1) is distinct from a.is_correct)
            then 'OK' else 'PROBLÈME' end
order by controle;
