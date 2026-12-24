-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9j : ligues simples, jour à l'heure de Paris
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09ia. Peut être lancé plusieurs fois sans risque.
--
-- Ce qu'il fait :
--   * le jour du défi et de la connexion suit l'heure de Paris, calculé dans UNE
--     seule fonction : arena_day() ;
--   * les ligues privées : 20 membres, 5 ligues par personne, invitation par code ;
--   * les saisons de 21 jours : points par place, 19 meilleurs jours comptés ;
--   * un chat par jour de défi, caché tant que je n'ai pas joué ;
--   * la suppression de compte sait quoi faire des ligues.
--
-- Tout est fermé : l'app ne lit et n'écrit aucune table, elle passe par des
-- fonctions. Une ligue ne donne ni XP, ni badge, ni avantage.
--
-- Il n'y a pas de tâche de nuit : la première personne qui ouvre une ligue
-- « ferme » les jours passés. Le résultat est le même, quel que soit le moment.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.avatars') is null then
    raise exception 'Lance d''abord le fichier 09ia. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Le jour, à un seul endroit ----------
-- Plus tard, une ligue pourra donner son propre fuseau.
create or replace function public.arena_day(p_at timestamptz default now(), p_zone text default 'Europe/Paris') returns date
language sql stable set search_path = '' as $$
  select (p_at at time zone p_zone)::date;
$$;

-- Les trois fonctions qui lisaient le jour UTC. Seul le calcul du jour change.
create or replace function public.checkin() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := public.arena_day();
  s public.user_stats%rowtype;
  new_streak integer;
  gained integer := 0;
begin
  if me is null then raise exception 'non authentifié'; end if;
  select * into s from public.user_stats where user_id = me for update;
  if s.last_active_date >= today then
    return jsonb_build_object('xp', s.xp, 'level', s.level,
                              'streak', s.current_streak, 'already_checked_in', true);
  end if;
  new_streak := case when s.last_active_date = today - 1 then s.current_streak + 1 else 1 end;
  gained := 5;
  update public.user_stats set
    current_streak = new_streak,
    longest_streak = greatest(longest_streak, new_streak),
    last_active_date = today,
    xp = xp + gained,
    level = floor(sqrt((xp + gained) / 100.0))::int + 1,
    updated_at = now()
  where user_id = me
  returning * into s;
  insert into public.xp_events (user_id, amount, reason) values (me, gained, 'daily_checkin');
  return jsonb_build_object('xp', s.xp, 'level', s.level,
                            'streak', s.current_streak, 'already_checked_in', false);
end $$;

create or replace function public.arena_can_play(p_user uuid, p_challenge uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.arena_challenges
    where id = p_challenge and scope = 'commun' and day = public.arena_day()
  );
$$;

create or replace function public.daily_challenge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  challenge uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.arena_call_allowed(me) then return jsonb_build_object('status', 'too_fast'); end if;
  challenge := public.arena_ensure_daily(public.arena_day());
  if challenge is null then return jsonb_build_object('status', 'no_challenge'); end if;

  perform public.arena_close_expired(me);
  return jsonb_build_object('status', 'ok') || public.arena_summary(me, challenge);
end $$;

-- ---------- 2. Les tables ----------
create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 30),
  theme_id uuid references public.themes(id) on delete set null, -- prévu, pas utilisé
  max_members smallint not null default 20 check (max_members between 2 and 20),
  created_at timestamptz not null default now()
);

-- Un membre a son propre numéro (id). Si son compte est supprimé, "user_id" se
-- vide : ses résultats restent, mais plus rien ne dit à qui ils étaient.
create table if not exists public.league_members (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  role text not null default 'membre' check (role in ('admin', 'membre')),
  joined_at timestamptz not null default clock_timestamp(),
  joined_on date not null default public.arena_day(),
  left_at timestamptz, -- vide = membre actuel
  unique (league_id, user_id),
  check (role = 'membre' or left_at is null)
);
create unique index if not exists league_members_admin_key on public.league_members (league_id) where role = 'admin';
create index if not exists league_members_user_idx on public.league_members (user_id) where left_at is null;

-- Une seule invitation à la fois : en créer une nouvelle annule l'ancienne.
create table if not exists public.league_invites (
  league_id uuid primary key references public.leagues(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9A-F]{20}$'),
  expires_at timestamptz not null default now() + interval '7 days'
);

create table if not exists public.league_seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  number integer not null check (number >= 1),
  starts_on date not null,
  ends_on date not null,
  closed_through date not null, -- le dernier jour calculé et figé
  finished_at timestamptz,      -- vide = saison en cours
  theme_id uuid references public.themes(id) on delete set null, -- prévu, pas utilisé
  unique (league_id, number),
  check (ends_on >= starts_on)
);

-- Une ligne par jour et par membre qui a joué. Pas de ligne = 0 point.
create table if not exists public.league_results (
  season_id uuid not null references public.league_seasons(id) on delete cascade,
  member_id uuid not null references public.league_members(id) on delete cascade,
  day date not null,
  score smallint not null,
  time_ms integer not null,
  rank smallint not null,
  points smallint not null,
  primary key (season_id, member_id, day)
);
create index if not exists league_results_member_idx on public.league_results (member_id);

-- Le classement final de chaque saison, figé.
create table if not exists public.league_podiums (
  season_id uuid not null references public.league_seasons(id) on delete cascade,
  member_id uuid not null references public.league_members(id) on delete cascade,
  rank smallint not null,
  points integer not null,
  days_won smallint not null,
  days_played smallint not null,
  primary key (season_id, member_id)
);
create index if not exists league_podiums_member_idx on public.league_podiums (member_id);

create table if not exists public.league_messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique, -- l'ordre d'arrivée
  season_id uuid not null references public.league_seasons(id) on delete cascade,
  member_id uuid not null references public.league_members(id) on delete cascade,
  challenge_id uuid not null references public.arena_challenges(id) on delete cascade, -- le jeu du jour
  body text check (char_length(body) between 1 and 300), -- vide = message retiré
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check ((body is null) = (removed_at is not null))
);
create index if not exists league_messages_chat_idx on public.league_messages (season_id, challenge_id, seq);
create index if not exists league_messages_member_idx on public.league_messages (member_id);

-- ---------- 3. Les signalements : la modération existante, étendue ----------
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check
  check (target_type in ('post', 'comment', 'profile', 'league_message'));

-- La copie d'un message signalé. Elle reste jusqu'à la fin du traitement, même si
-- le message est retiré, trop ancien, ou si la ligue est supprimée. Elle part avec
-- le compte de son auteur.
create table if not exists public.report_evidence (
  report_id uuid primary key references public.reports(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  written_at timestamptz not null
);

create or replace function public.reports_clear_evidence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.report_evidence where report_id = new.id;
  return null;
end $$;
drop trigger if exists trg_reports_clear_evidence on public.reports;
create trigger trg_reports_clear_evidence after update of status on public.reports
  for each row when (new.status in ('resolved', 'dismissed')) execute function public.reports_clear_evidence();

create or replace function public.moderate_content(p_type text, p_id uuid, p_hide boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'accès refusé'; end if;
  if p_type = 'post' then
    update public.posts set is_hidden = p_hide where id = p_id;
  elsif p_type = 'comment' then
    update public.comments set is_hidden = p_hide where id = p_id;
  elsif p_type = 'league_message' and p_hide then
    update public.league_messages set body = null, removed_at = now() where id = p_id and removed_at is null;
  else
    raise exception 'type inconnu';
  end if;
  insert into public.moderation_log (staff_id, action, target_type, target_id)
  values ((select auth.uid()), case when p_hide then 'hide' else 'unhide' end, p_type, p_id);
end $$;

-- ---------- 4. Règles internes (interdites à l'app) ----------

-- Au plus p_max actions de ce type pendant p_window (une heure au maximum).
-- Une action refusée ne compte pas.
create or replace function public.rate_allow(p_user uuid, p_kind text, p_max integer, p_window interval) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || p_kind, 0));
  delete from public.rate_events r where r.id in (
    select old.id from public.rate_events old
    where old.created_at < now() - interval '1 hour'
    order by old.created_at limit 100
    for update skip locked
  );
  if (select count(*) from public.rate_events r
      where r.user_id = p_user and r.kind = p_kind and r.created_at > clock_timestamp() - p_window) >= p_max then
    return false;
  end if;
  insert into public.rate_events (user_id, kind, created_at) values (p_user, p_kind, clock_timestamp());
  return true;
end $$;

-- Les points d'une place.
create or replace function public.league_points(p_rank bigint) returns integer
language sql immutable set search_path = '' as $$
  select coalesce((array[100, 85, 70, 55, 40, 30, 20, 10])[p_rank], 5);
$$;

-- Le filtre du chat reprend la liste des pseudos, mais seulement les insultes les
-- plus graves : entre amis, « merde » passe. Réglable avec la colonne "chat".
alter table public.username_words add column if not exists chat boolean not null default false;
update public.username_words set chat = true where word in (
  'connard', 'conard', 'connasse', 'salope', 'encule', 'pute', 'putes', 'petasse', 'pouffiasse', 'ntm', 'fdp',
  'pd', 'pede', 'tapette', 'tarlouze', 'gouine', 'negre', 'bougnoule', 'bicot', 'youpin', 'chinetoque',
  'bitch', 'cunt', 'whore', 'slut', 'nigger', 'nigga', 'faggot', 'nazi', 'hitler', 'daesh', 'violeur', 'pedophile');

-- null = rien à redire ; sinon 'link' ou 'forbidden'.
create or replace function public.chat_problem(p_text text) returns text
language sql stable security definer set search_path = '' as $$
  with plain as (
    select translate(lower(p_text), 'àâäáãçéèêëîïíôöóõùûüúñ', 'aaaaaceeeeiiioooouuuun') as t
  ), pieces as (
    select public.username_flat(piece) as form from plain, regexp_split_to_table(plain.t, '[^a-z0-9]+') as piece
  )
  select case
    when (select t ~ '(https?:|www\.|://|\m[a-z0-9-]+\.(com|fr|net|org|io|gg|co|tv|app|be|ch|ca|eu|uk|de|es|it|info|link|ly|xyz|site|online|shop|me/|to/|gl/))' from plain)
      then 'link'
    when exists (select 1 from pieces p join public.username_words w on w.chat
                 and (p.form = w.word or (w.match = 'partout' and p.form like '%' || w.word || '%')))
      then 'forbidden'
  end;
$$;

-- Le nom montré à la personne connectée.
create or replace function public.league_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_user is null then 'Ancien membre'
    when public.is_blocked_with(p_user) then 'Joueur masqué'
    else coalesce((select username from public.profiles where id = p_user), 'Ancien membre') end;
$$;

-- Mon numéro de membre si je suis dans la ligue maintenant, sinon null.
create or replace function public.league_me(p_league uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.league_members
  where league_id = p_league and user_id = (select auth.uid()) and left_at is null;
$$;

-- Ai-je fini le défi commun de ce jour ?
create or replace function public.league_has_played(p_user uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.arena_attempts t join public.arena_challenges c on c.id = t.challenge_id
    where t.user_id = p_user and t.mode = 'classe' and t.attempt_no = 1 and t.finished_at is not null
      and c.scope = 'commun' and c.locale = 'fr' and c.day = p_day);
$$;

-- Le classement d'un jour, d'après les parties. Meilleur score, puis temps le plus
-- court ; tout pareil = même rang. p_all = compter aussi les parties abandonnées :
-- le score obtenu est gardé, avec le temps le plus long possible.
create or replace function public.league_ranking(p_league uuid, p_day date, p_all boolean)
returns table (member_id uuid, score smallint, time_ms integer, rank bigint)
language sql stable security definer set search_path = '' as $$
  with played as (
    select m.id, t.score,
           case when t.finished_at is not null then t.time_ms
                else 1000 * f.seconds * (select count(*)::integer from public.arena_rounds r
                                         where r.challenge_id = c.id and r.set_no = 1) end as time_ms
    from public.arena_challenges c
    join public.arena_formats f on f.id = c.format
    join public.arena_attempts t on t.challenge_id = c.id and t.mode = 'classe' and t.attempt_no = 1
    join public.league_members m on m.user_id = t.user_id
    where c.scope = 'commun' and c.locale = 'fr' and c.day = p_day
      and m.league_id = p_league and m.left_at is null and m.joined_on <= p_day
      and (p_all or t.finished_at is not null)
  )
  select id, score, time_ms, rank() over (order by score desc, time_ms) from played;
$$;

-- Le classement d'une saison, d'après les jours figés. Les 2 plus mauvais jours
-- ne comptent pas : on additionne les meilleurs jours (19 sur 21), un jour non
-- joué valant 0. Égalité de points : temps moyen le plus court ; sinon même rang.
create or replace function public.league_standings(p_season uuid)
returns table (member_id uuid, points bigint, days_won bigint, days_played bigint, rank bigint)
language sql stable security definer set search_path = '' as $$
  with season as (
    select s.league_id, greatest(s.ends_on - s.starts_on - 1, 1) as kept from public.league_seasons s where s.id = p_season
  ), days as (
    select r.*, row_number() over (partition by r.member_id order by r.points desc, r.day) as place
    from public.league_results r where r.season_id = p_season
  ), totals as (
    select m.id,
           coalesce(sum(d.points) filter (where d.place <= season.kept), 0) as points,
           count(*) filter (where d.rank = 1) as days_won,
           count(d.day) as days_played,
           coalesce(avg(d.time_ms), 1e9) as average_time
    from season
    join public.league_members m on m.league_id = season.league_id and m.left_at is null
    left join days d on d.member_id = m.id
    group by m.id
  )
  select t.id, t.points, t.days_won, t.days_played, rank() over (order by t.points desc, t.average_time) from totals t;
$$;

-- Le ménage : les messages partent 30 jours après la fin de leur saison.
create or replace function public.league_clean() returns void
language sql security definer set search_path = '' as $$
  delete from public.league_messages g where g.id in (
    select old.id from public.league_messages old
    join public.league_seasons s on s.id = old.season_id
    where s.ends_on + 30 < public.arena_day()
    limit 1000);
$$;

-- Ferme les jours passés d'une ligue, termine la saison et ouvre la suivante.
-- Un jour se ferme 2 minutes après minuit : la dernière réponse a pu partir juste avant.
create or replace function public.league_sync(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := public.arena_day();
  closable date := public.arena_day(now() - interval '2 minutes') - 1;
  season public.league_seasons%rowtype;
begin
  -- Une seule mise à jour à la fois par ligue.
  perform pg_advisory_xact_lock(hashtextextended(p_league::text || 'ligue', 0));
  if not exists (select 1 from public.leagues where id = p_league) then return; end if;
  loop
    select * into season from public.league_seasons s where s.league_id = p_league order by s.number desc limit 1;
    if season.id is null or season.finished_at is not null then
      -- La saison suivante s'enchaîne, sauf après une longue absence.
      if season.id is null or closable - season.ends_on >= 21 then season.starts_on := today;
      else season.starts_on := season.ends_on + 1; end if;
      insert into public.league_seasons (league_id, number, starts_on, ends_on, closed_through)
      values (p_league, coalesce(season.number, 0) + 1, season.starts_on, season.starts_on + 20, season.starts_on - 1)
      returning * into season;
    end if;

    while season.closed_through < least(season.ends_on, closable) loop
      season.closed_through := season.closed_through + 1;
      insert into public.league_results (season_id, member_id, day, score, time_ms, rank, points)
      select season.id, r.member_id, season.closed_through, r.score, r.time_ms, r.rank, public.league_points(r.rank)
      from public.league_ranking(p_league, season.closed_through, true) r;
    end loop;
    update public.league_seasons set closed_through = season.closed_through where id = season.id;
    exit when season.closed_through < season.ends_on;

    insert into public.league_podiums (season_id, member_id, rank, points, days_won, days_played)
    select season.id, t.member_id, t.rank, t.points, t.days_won, t.days_played
    from public.league_standings(season.id) t where t.days_played > 0;
    update public.league_seasons set finished_at = now() where id = season.id;
  end loop;
  perform public.league_clean();
end $$;

-- La série de la ligue : les jours de suite où au moins 2 membres ont joué.
-- Un jour sans aucun défi (pas assez de questions) ne casse pas la série.
-- Aujourd'hui s'ajoute dès que 2 membres ont fini.
create or replace function public.league_streak(p_league uuid) returns integer
language sql stable security definer set search_path = '' as $$
  with days as (
    select c.day, (select count(*) from public.league_results r join public.league_seasons s on s.id = r.season_id
                   where s.league_id = p_league and r.day = c.day) >= 2 as good
    from public.arena_challenges c
    where c.scope = 'commun' and c.locale = 'fr'
      and c.day between (select min(starts_on) from public.league_seasons where league_id = p_league)
                    and (select max(closed_through) from public.league_seasons where league_id = p_league)
  )
  select (select count(*) from days
          where day > coalesce((select max(day) from days where not good), '-infinity'))::integer
       + case when (select count(*) from public.league_ranking(p_league, public.arena_day(), false)) >= 2 then 1 else 0 end;
$$;

-- Un membre s'en va : l'admin est remplacé par le plus ancien. Personne ne reste =
-- la ligue disparaît. À appeler après league_sync.
create or replace function public.league_member_out(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  gone public.league_members%rowtype;
  heir uuid;
begin
  select * into gone from public.league_members where id = p_member and left_at is null;
  if not found then return; end if;
  update public.league_members set left_at = clock_timestamp(), role = 'membre' where id = p_member;
  select id into heir from public.league_members
  where league_id = gone.league_id and left_at is null order by joined_at, id limit 1;
  if heir is null then
    delete from public.leagues where id = gone.league_id;
  elsif gone.role = 'admin' then
    update public.league_members set role = 'admin' where id = heir;
  end if;
end $$;

-- ---------- 5. Un compte est supprimé ----------
-- AVANT la suppression, quand tout existe encore : on fige les jours passés, on
-- transmet le rôle d'admin et on efface ses messages. Ensuite "user_id" se vide
-- tout seul, et ses résultats deviennent ceux d'un « Ancien membre ».
create or replace function public.league_before_account_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  member record;
begin
  for member in select id, league_id from public.league_members where user_id = old.id order by league_id loop
    begin
      perform public.league_sync(member.league_id);
    exception when others then
      -- Un problème de calcul ne doit jamais empêcher quelqu'un de partir.
      raise warning 'ligue % : jours non figés avant la suppression d''un compte', member.league_id;
    end;
    delete from public.league_messages where member_id = member.id;
    perform public.league_member_out(member.id);
  end loop;
  return old;
end $$;
create or replace trigger trg_league_before_account_delete before delete on auth.users
  for each row execute function public.league_before_account_delete();

-- ---------- 6. Fonctions appelables par l'app : la ligue ----------
-- Toutes répondent par un "status". « not_available » veut dire : cette ligue
-- n'existe pas, ou tu n'en es pas membre. On ne dit pas laquelle des deux.

create or replace function public.league_create(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  clean text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  created uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if clean is null or char_length(clean) not between 3 and 30 or clean ~ '[[:cntrl:]]' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if public.chat_problem(clean) is not null then return jsonb_build_object('status', 'forbidden'); end if;
  if not public.rate_allow(me, 'ligue_creer', 5, interval '1 hour') then return jsonb_build_object('status', 'too_fast'); end if;

  perform pg_advisory_xact_lock(hashtextextended(me::text || 'mes ligues', 0));
  if (select count(*) from public.league_members where user_id = me and left_at is null) >= 5 then
    return jsonb_build_object('status', 'limit');
  end if;
  insert into public.leagues (name) values (clean) returning id into created;
  insert into public.league_members (league_id, user_id, role) values (created, me, 'admin');
  perform public.league_sync(created);
  return jsonb_build_object('status', 'ok', 'league_id', created);
end $$;

-- Crée un code valable 7 jours (admin seulement). L'ancien code ne marche plus.
create or replace function public.league_invite(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  hex text := upper(replace(gen_random_uuid()::text, '-', ''));
  -- 20 caractères tirés au sort (80 bits). On évite les deux places fixes d'un uuid.
  new_code text := substr(hex, 1, 12) || substr(hex, 18, 8);
  until timestamptz := now() + interval '7 days';
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not exists (select 1 from public.league_members where id = public.league_me(p_league) and role = 'admin') then
    return jsonb_build_object('status', 'not_available');
  end if;
  if not public.rate_allow(me, 'ligue_inviter', 10, interval '1 hour') then return jsonb_build_object('status', 'too_fast'); end if;
  insert into public.league_invites (league_id, code, expires_at) values (p_league, new_code, until)
  on conflict (league_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return jsonb_build_object('status', 'ok', 'code', new_code, 'expires_at', until);
end $$;

-- 10 essais de code par heure. Code faux ou périmé : même réponse.
create or replace function public.league_join(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.rate_allow(me, 'ligue_code', 10, interval '1 hour') then return jsonb_build_object('status', 'too_fast'); end if;
  select league_id into target from public.league_invites
  where code = upper(regexp_replace(left(p_code, 60), '[^0-9A-Za-z]', '', 'g')) and expires_at > now();
  if target is null then return jsonb_build_object('status', 'invalid'); end if;

  perform pg_advisory_xact_lock(hashtextextended(me::text || 'mes ligues', 0));
  perform public.league_sync(target); -- prend aussi le verrou de la ligue
  -- La ligue a pu disparaître, ou le code changer, pendant l'attente.
  if not exists (select 1 from public.league_invites where league_id = target and expires_at > now()
                 and code = upper(regexp_replace(left(p_code, 60), '[^0-9A-Za-z]', '', 'g'))) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if public.league_me(target) is not null then return jsonb_build_object('status', 'ok', 'league_id', target); end if;
  if (select count(*) from public.league_members where user_id = me and left_at is null) >= 5 then
    return jsonb_build_object('status', 'limit');
  end if;
  if (select count(*) from public.league_members where league_id = target and left_at is null)
     >= (select max_members from public.leagues where id = target) then
    return jsonb_build_object('status', 'full');
  end if;
  insert into public.league_members (league_id, user_id) values (target, me)
  on conflict (league_id, user_id) do update
    set left_at = null, joined_at = clock_timestamp(), joined_on = public.arena_day();
  return jsonb_build_object('status', 'ok', 'league_id', target);
end $$;

create or replace function public.league_leave(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if public.league_me(p_league) is null then return jsonb_build_object('status', 'not_available'); end if;
  perform public.league_sync(p_league);
  perform public.league_member_out(public.league_me(p_league));
  return jsonb_build_object('status', 'ok');
end $$;

-- L'admin retire quelqu'un. Le code en cours est annulé : pour revenir, il faut
-- une nouvelle invitation.
create or replace function public.league_remove_member(p_league uuid, p_member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if public.league_me(p_league) is null then return jsonb_build_object('status', 'not_available'); end if;
  perform public.league_sync(p_league);
  if not exists (select 1 from public.league_members where id = public.league_me(p_league) and role = 'admin')
     or p_member = public.league_me(p_league)
     or not exists (select 1 from public.league_members where id = p_member and league_id = p_league and left_at is null) then
    return jsonb_build_object('status', 'not_available');
  end if;
  delete from public.league_invites where league_id = p_league;
  perform public.league_member_out(p_member);
  return jsonb_build_object('status', 'ok');
end $$;

-- L'admin supprime la ligue : résultats, podiums et messages partent avec.
create or replace function public.league_delete(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_league::text || 'ligue', 0));
  if not exists (select 1 from public.league_members where id = public.league_me(p_league) and role = 'admin') then
    return jsonb_build_object('status', 'not_available');
  end if;
  delete from public.leagues where id = p_league;
  return jsonb_build_object('status', 'ok');
end $$;

-- Mes ligues. Mon rang ne tient compte que des jours fermés : rien sur aujourd'hui.
create or replace function public.my_leagues() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  league uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if not public.rate_allow(me, 'ligue_lire', 60, interval '1 minute') then return jsonb_build_object('status', 'too_fast'); end if;
  for league in select league_id from public.league_members where user_id = me and left_at is null order by league_id loop
    perform public.league_sync(league);
  end loop;
  return jsonb_build_object('status', 'ok', 'played_today', public.league_has_played(me, public.arena_day()),
    'leagues', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'role', m.role,
        'members', (select count(*) from public.league_members x where x.league_id = l.id and x.left_at is null),
        'season', s.number, 'day', public.arena_day() - s.starts_on + 1, 'days', s.ends_on - s.starts_on + 1,
        'rank', t.rank, 'points', t.points, 'streak', public.league_streak(l.id)) order by m.joined_at)
      from public.league_members m
      join public.leagues l on l.id = m.league_id
      join public.league_seasons s on s.league_id = l.id and s.finished_at is null
      join lateral public.league_standings(s.id) t on t.member_id = m.id
      where m.user_id = me and m.left_at is null), '[]'::jsonb));
end $$;

-- L'écran d'une ligue : classement, résultats de chaque jour fermé (pour le
-- graphique), anciens podiums. Rien sur aujourd'hui, sauf si j'ai joué.
create or replace function public.league_home(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mine uuid := public.league_me(p_league);
  season public.league_seasons%rowtype;
  is_admin boolean;
begin
  if mine is null then return jsonb_build_object('status', 'not_available'); end if;
  if not public.rate_allow(me, 'ligue_lire', 60, interval '1 minute') then return jsonb_build_object('status', 'too_fast'); end if;
  perform public.league_sync(p_league);
  select role = 'admin' into is_admin from public.league_members where id = mine;
  select * into season from public.league_seasons where league_id = p_league and finished_at is null;
  return jsonb_build_object('status', 'ok',
    'league', (select jsonb_build_object('id', l.id, 'name', l.name, 'max_members', l.max_members) from public.leagues l where l.id = p_league),
    'admin', is_admin,
    'invite', case when is_admin then (select jsonb_build_object('code', i.code, 'expires_at', i.expires_at)
                from public.league_invites i where i.league_id = p_league and i.expires_at > now()) end,
    'season', jsonb_build_object('number', season.number, 'starts_on', season.starts_on, 'ends_on', season.ends_on,
      'day', public.arena_day() - season.starts_on + 1, 'days', season.ends_on - season.starts_on + 1,
      'days_counted', season.ends_on - season.starts_on - 1),
    'today', public.arena_day(),
    'played_today', public.league_has_played(me, public.arena_day()),
    'streak', public.league_streak(p_league),
    'standings', (select jsonb_agg(jsonb_build_object('member_id', t.member_id, 'name', public.league_name(m.user_id),
        'me', t.member_id = mine, 'admin', m.role = 'admin', 'rank', t.rank, 'points', t.points,
        'days_won', t.days_won, 'days_played', t.days_played) order by t.rank, m.joined_at)
      from public.league_standings(season.id) t join public.league_members m on m.id = t.member_id),
    'results', coalesce((select jsonb_agg(jsonb_build_object('day', r.day, 'member_id', r.member_id,
        'rank', r.rank, 'points', r.points) order by r.day, r.rank)
      from public.league_results r join public.league_members m on m.id = r.member_id and m.left_at is null
      where r.season_id = season.id), '[]'::jsonb),
    'past_seasons', coalesce((select jsonb_agg(p.season order by p.number desc) from (
        select s.number, jsonb_build_object('number', s.number, 'starts_on', s.starts_on, 'ends_on', s.ends_on,
          'podium', (select coalesce(jsonb_agg(jsonb_build_object('name', public.league_name(m.user_id), 'me', m.id = mine,
              'rank', o.rank, 'points', o.points, 'days_won', o.days_won) order by o.rank, m.joined_at), '[]'::jsonb)
            from public.league_podiums o join public.league_members m on m.id = o.member_id
            where o.season_id = s.id and o.rank <= 3)) as season
        from public.league_seasons s where s.league_id = p_league and s.finished_at is not null
        order by s.number desc limit 10) p), '[]'::jsonb));
end $$;

-- Le résultat d'un jour. Aujourd'hui : seulement si j'ai fini le défi, et le
-- classement est provisoire. Sinon : "locked", avec le nombre de joueurs.
create or replace function public.league_day(p_league uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mine uuid := public.league_me(p_league);
  today date := public.arena_day();
  results jsonb;
begin
  if mine is null or p_day is null or p_day > today then return jsonb_build_object('status', 'not_available'); end if;
  if not public.rate_allow(me, 'ligue_lire', 60, interval '1 minute') then return jsonb_build_object('status', 'too_fast'); end if;
  perform public.league_sync(p_league);

  if exists (select 1 from public.league_seasons where league_id = p_league and p_day between starts_on and closed_through) then
    select jsonb_agg(jsonb_build_object('member_id', r.member_id, 'name', public.league_name(m.user_id), 'me', r.member_id = mine,
      'score', r.score, 'time_ms', r.time_ms, 'rank', r.rank, 'points', r.points) order by r.rank, m.joined_at) into results
    from public.league_results r join public.league_seasons s on s.id = r.season_id
    join public.league_members m on m.id = r.member_id
    where s.league_id = p_league and r.day = p_day;
    return jsonb_build_object('status', 'ok', 'day', p_day, 'final', true, 'results', coalesce(results, '[]'::jsonb));
  end if;

  -- Pas encore fermé : aujourd'hui, ou hier pendant les 2 minutes après minuit.
  if not public.league_has_played(me, p_day) then
    return jsonb_build_object('status', 'locked', 'day', p_day,
      'players', (select count(*) from public.league_ranking(p_league, p_day, false)));
  end if;
  select jsonb_agg(jsonb_build_object('member_id', r.member_id, 'name', public.league_name(m.user_id), 'me', r.member_id = mine,
    'score', r.score, 'time_ms', r.time_ms, 'rank', r.rank, 'points', public.league_points(r.rank)) order by r.rank, m.joined_at) into results
  from public.league_ranking(p_league, p_day, false) r join public.league_members m on m.id = r.member_id;
  return jsonb_build_object('status', 'ok', 'day', p_day, 'final', false, 'results', coalesce(results, '[]'::jsonb));
end $$;

-- ---------- 7. Fonctions appelables par l'app : le chat ----------

-- Ai-je le droit de lire le chat de ce jour ? Membre, pas avant mon arrivée, et
-- défi fini si c'est aujourd'hui. Contrôlé à CHAQUE appel.
create or replace function public.league_chat_access(p_league uuid, p_day date) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_day is null or p_day > public.arena_day() or not exists (
      select 1 from public.league_members m where m.id = public.league_me(p_league) and m.joined_on <= p_day)
      then 'not_available'
    when p_day = public.arena_day() and not public.league_has_played((select auth.uid()), p_day) then 'locked'
    else 'ok' end;
$$;

-- 50 messages au maximum par appel, 10 appels par minute.
--   p_after  : seulement les messages arrivés après ce numéro (rafraîchissement)
--   p_before : les messages d'avant ce numéro (remonter dans la discussion)
--   aucun    : les derniers messages
-- "removed" donne les messages retirés, pour les effacer d'un écran déjà ouvert.
create or replace function public.league_chat(p_league uuid, p_day date, p_after bigint default null, p_before bigint default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mine uuid := public.league_me(p_league);
  access text := public.league_chat_access(p_league, p_day);
  page jsonb;
begin
  if access <> 'ok' then return jsonb_build_object('status', access); end if;
  if not public.rate_allow(me, 'ligue_chat', 10, interval '1 minute') then return jsonb_build_object('status', 'too_fast'); end if;

  with visible as (
    select g.id, g.seq, g.member_id, g.body, g.created_at, m.user_id
    from public.league_messages g
    join public.league_seasons s on s.id = g.season_id
    join public.arena_challenges c on c.id = g.challenge_id
    join public.league_members m on m.id = g.member_id
    where s.league_id = p_league and c.day = p_day and g.removed_at is null
      and (p_after is null or g.seq > p_after) and (p_before is null or g.seq < p_before)
      and not coalesce(public.is_blocked_with(m.user_id), false)
  ), chosen as (
    -- Après : les plus anciens d'abord, pour ne rien sauter. Sinon : les plus récents.
    select * from visible order by case when p_after is not null then seq else -seq end limit 50
  )
  select jsonb_agg(jsonb_build_object('id', id, 'seq', seq, 'member_id', member_id, 'name', public.league_name(user_id),
    'mine', member_id = mine, 'body', body, 'created_at', created_at) order by seq) into page from chosen;

  return jsonb_build_object('status', 'ok', 'messages', coalesce(page, '[]'::jsonb),
    'removed', coalesce((select jsonb_agg(x.id) from (
      select g.id from public.league_messages g
      join public.league_seasons s on s.id = g.season_id join public.arena_challenges c on c.id = g.challenge_id
      where s.league_id = p_league and c.day = p_day and g.removed_at is not null
      order by g.removed_at desc limit 100) x), '[]'::jsonb));
end $$;

-- Écrire dans le chat d'aujourd'hui, une fois le défi fini. Les jours passés se lisent seulement.
create or replace function public.league_post(p_league uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := public.arena_day();
  access text := public.league_chat_access(p_league, today);
  clean text := btrim(p_body, E' \t\r\n');
  problem text;
  sent public.league_messages%rowtype;
begin
  if access <> 'ok' then return jsonb_build_object('status', access); end if;
  -- Refuse les caractères invisibles qui retournent le texte ou cachent un mot.
  if clean is null or char_length(clean) not between 1 and 300
     or clean ~ E'[\\u0001-\\u0009\\u000B-\\u001F\\u007F\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060\\u2066-\\u2069\\uFEFF]' then
    return jsonb_build_object('status', 'invalid');
  end if;
  problem := public.chat_problem(clean);
  if problem is not null then return jsonb_build_object('status', problem); end if;
  if not public.rate_allow(me, 'ligue_message', 5, interval '1 minute') then return jsonb_build_object('status', 'too_fast'); end if;

  -- Le verrou de la ligue range les messages dans l'ordre : aucun n'est sauté par "p_after".
  perform public.league_sync(p_league);
  insert into public.league_messages (season_id, member_id, challenge_id, body)
  select s.id, public.league_me(p_league), c.id, clean
  from public.league_seasons s, public.arena_challenges c
  where s.league_id = p_league and today between s.starts_on and s.ends_on
    and c.scope = 'commun' and c.locale = 'fr' and c.day = today and public.league_me(p_league) is not null
  returning * into sent;
  if sent.id is null then return jsonb_build_object('status', 'not_available'); end if;
  return jsonb_build_object('status', 'ok', 'id', sent.id, 'seq', sent.seq, 'created_at', sent.created_at);
end $$;

-- Retirer un message : le sien, ou n'importe lequel si on est admin de la ligue.
create or replace function public.league_message_remove(p_message uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine uuid;
begin
  select public.league_me(s.league_id) into mine
  from public.league_messages g join public.league_seasons s on s.id = g.season_id where g.id = p_message;
  update public.league_messages g set body = null, removed_at = now()
  where g.id = p_message and g.removed_at is null and mine is not null
    and (g.member_id = mine or exists (select 1 from public.league_members m where m.id = mine and m.role = 'admin'));
  return jsonb_build_object('status', case when found then 'ok' else 'not_available' end);
end $$;

-- Signaler un message que je peux lire. Une copie est gardée pour la modération.
create or replace function public.league_message_report(p_message uuid, p_reason text, p_details text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  found_message record;
  report uuid;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'spoiler', 'illegal', 'other')
     or char_length(p_details) > 1000 or (p_reason = 'other' and coalesce(p_details, '') !~ '\S') then
    return jsonb_build_object('status', 'invalid');
  end if;
  select g.body, g.created_at, m.user_id into found_message
  from public.league_messages g
  join public.league_seasons s on s.id = g.season_id
  join public.arena_challenges c on c.id = g.challenge_id
  join public.league_members m on m.id = g.member_id
  where g.id = p_message and g.removed_at is null and m.user_id <> me
    and public.league_chat_access(s.league_id, c.day) = 'ok' and not public.is_blocked_with(m.user_id);
  if not found then return jsonb_build_object('status', 'not_available'); end if;
  if not public.rate_allow(me, 'signalement', 10, interval '1 hour') then return jsonb_build_object('status', 'too_fast'); end if;

  insert into public.reports (reporter_id, target_type, target_id, reason, details)
  values (me, 'league_message', p_message, p_reason, nullif(btrim(p_details), ''))
  on conflict (reporter_id, target_type, target_id) do nothing returning id into report;
  if report is not null then
    insert into public.report_evidence (report_id, author_id, body, written_at)
    values (report, found_message.user_id, found_message.body, found_message.created_at);
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

-- ---------- 8. Sécurité par ligne (RLS) et droits ----------
-- RLS activée sans aucune règle : aucune table n'est ouverte à l'app.
alter table public.leagues          enable row level security;
alter table public.league_members   enable row level security;
alter table public.league_invites   enable row level security;
alter table public.league_seasons   enable row level security;
alter table public.league_results   enable row level security;
alter table public.league_podiums   enable row level security;
alter table public.league_messages  enable row level security;
alter table public.report_evidence  enable row level security;
revoke all on public.leagues, public.league_members, public.league_invites, public.league_seasons,
  public.league_results, public.league_podiums, public.league_messages, public.report_evidence
  from public, anon, authenticated;

do $$
declare
  f record;
begin
  -- Tout fermer, puis ouvrir seulement les fonctions de l'app.
  for f in select p.oid::regprocedure as name, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname like 'league\_%' or p.proname in (
             'my_leagues', 'arena_day', 'arena_can_play', 'daily_challenge', 'checkin', 'rate_allow', 'chat_problem',
             'moderate_content', 'reports_clear_evidence')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.name);
    if f.proname in ('checkin', 'daily_challenge', 'moderate_content', 'my_leagues', 'league_create', 'league_invite',
        'league_join', 'league_leave', 'league_remove_member', 'league_delete', 'league_home', 'league_day', 'league_chat',
        'league_post', 'league_message_remove', 'league_message_report') then
      execute format('grant execute on function %s to authenticated', f.name);
    end if;
  end loop;
end $$;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule). Attendu : "OK" sur les huit lignes.
-- =====================================================================
with roles(name) as (values ('anon'), ('authenticated')),
tables(name) as (values ('leagues'), ('league_members'), ('league_invites'), ('league_seasons'), ('league_results'),
  ('league_podiums'), ('league_messages'), ('report_evidence')),
functions as (
  select p.oid, p.proname, p.prosecdef, coalesce(p.proconfig::text like '%search_path=%', false) as fixed,
         p.proname in ('checkin', 'daily_challenge', 'moderate_content', 'my_leagues', 'league_create', 'league_invite',
           'league_join', 'league_leave', 'league_remove_member', 'league_delete', 'league_home', 'league_day', 'league_chat',
           'league_post', 'league_message_remove', 'league_message_report') as for_app
  from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'league\_%' or p.proname in (
    'my_leagues', 'arena_day', 'arena_can_play', 'daily_challenge', 'checkin', 'rate_allow', 'chat_problem',
    'moderate_content', 'reports_clear_evidence')))
select '1. Les huit tables sont fermées à l''app' as controle,
       case when (select count(*) = 8 and bool_and(c.relrowsecurity) from tables t join pg_class c on c.oid = ('public.' || t.name)::regclass)
             and not exists (select 1 from tables t join pg_policy p on p.polrelid = ('public.' || t.name)::regclass)
             and not exists (select 1 from tables t cross join roles r
                             where has_table_privilege(r.name, 'public.' || t.name, 'select, insert, update, delete, truncate')
                                or has_any_column_privilege(r.name, 'public.' || t.name, 'select, insert, update'))
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Seules les 16 fonctions prévues sont ouvertes, aux personnes connectées',
       case when (select count(*) filter (where for_app) = 16
                     and bool_and(fixed and has_function_privilege('authenticated', oid, 'execute') = for_app
                                  and not has_function_privilege('anon', oid, 'execute')) from functions)
            then 'OK' else 'PROBLÈME' end
union all
select '3. Le jour vient d''une seule fonction, à l''heure de Paris',
       case when public.arena_day('2027-01-01 23:30+00') = '2027-01-02' and public.arena_day('2027-07-01 22:30+00') = '2027-07-02'
             and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
                  and proname in ('checkin', 'daily_challenge', 'arena_can_play') and (prosrc ~* '''utc''' or prosrc not like '%arena_day(%'))
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les points par place sont les bons',
       case when (select array_agg(public.league_points(n) order by n) from generate_series(1, 10) n)
                 = array[100, 85, 70, 55, 40, 30, 20, 10, 5, 5]
            then 'OK' else 'PROBLÈME' end
union all
select '5. Un compte supprimé vide le nom du membre, sans toucher aux résultats',
       case when exists (select 1 from pg_constraint where contype = 'f' and confdeltype = 'n'
                  and conrelid = 'public.league_members'::regclass and confrelid = 'auth.users'::regclass)
            then 'OK' else 'PROBLÈME' end
union all
select '6. La suppression de compte prévient les ligues',
       case when exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
                  and tgname = 'trg_league_before_account_delete' and tgenabled = 'O')
            then 'OK' else 'PROBLÈME' end
union all
select '7. Un message de ligue peut être signalé',
       case when exists (select 1 from pg_constraint where conrelid = 'public.reports'::regclass
                  and conname = 'reports_target_type_check' and pg_get_constraintdef(oid) like '%league_message%')
            then 'OK' else 'PROBLÈME' end
union all
select '8. Les ligues ne donnent aucun XP',
       case when not exists (select 1 from functions where proname like '%league%'
                  and pg_get_functiondef(oid) ~ '(award_xp|arena_grant_xp|xp_events|award_badge)')
            then 'OK' else 'PROBLÈME' end
order by controle;
