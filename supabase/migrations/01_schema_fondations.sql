-- =====================================================================
-- TV WATCH PARTY - Schéma partie 1 : fondations, suivi, social, sécurité
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- Principe de sécurité : tout est interdit par défaut, puis on autorise
-- uniquement ce qui est nécessaire (RLS + droits par colonne).
-- Les écritures sensibles (XP, abonnements, rôles) se font côté serveur.
-- =====================================================================

-- ---------- 0. Verrouillage par défaut des futurs objets ----------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------- 1. Tables ----------

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text check (char_length(display_name) <= 40),
  avatar_url text check (char_length(avatar_url) <= 500),
  bio text check (char_length(bio) <= 300),
  is_private boolean not null default false,
  locale text not null default 'fr' check (char_length(locale) <= 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Rôles du personnel (aucun accès client : géré par le serveur uniquement)
create table public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('moderator', 'admin')),
  primary key (user_id, role)
);

-- Droits d'abonnement (écrits uniquement par le webhook RevenueCat côté serveur)
create table public.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier text not null default 'free' check (tier in ('free', 'plus', 'premium')),
  status text not null default 'active'
    check (status in ('active', 'grace_period', 'billing_issue', 'cancelled', 'expired')),
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- XP, niveau, séries (écrits uniquement par des fonctions serveur)
create table public.user_stats (
  user_id uuid primary key references auth.users(id) on delete cascade,
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_active_date date,
  updated_at timestamptz not null default now()
);

create table public.xp_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);
create index on public.xp_events (user_id, created_at desc);

-- Catalogue (cache des données d'une API sous licence ; écrit par le serveur)
create table public.titles (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'tmdb',
  external_id text not null,
  media_type text not null check (media_type in ('movie', 'tv', 'anime', 'documentary')),
  title text not null,
  original_title text,
  overview text,
  poster_path text,
  release_date date,
  updated_at timestamptz not null default now(),
  unique (provider, external_id, media_type)
);
create index on public.titles (title);

-- Suivi personnel
create table public.watch_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id uuid not null references public.titles(id) on delete cascade,
  status text not null default 'watchlist'
    check (status in ('watchlist', 'watching', 'completed', 'dropped')),
  rating smallint check (rating between 1 and 10),
  review text check (char_length(review) <= 3000),
  contains_spoilers boolean not null default false,
  started_at date,
  completed_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, title_id)
);
create index on public.watch_entries (user_id, updated_at desc);

-- Amis / abonnements
create table public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index on public.follows (followee_id);

create table public.blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index on public.blocks (blocked_id);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'watch', 'review', 'achievement')),
  body text not null check (char_length(body) between 1 and 2000),
  title_id uuid references public.titles(id) on delete set null,
  contains_spoilers boolean not null default false,
  visibility text not null default 'public' check (visibility in ('public', 'followers')),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.posts (author_id, created_at desc);
create index on public.posts (created_at desc);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.comments (post_id, created_at);

create table public.reactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  kind text not null check (kind in ('like', 'love', 'laugh', 'wow', 'sad', 'fire')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index on public.reactions (post_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment', 'profile')),
  target_id uuid not null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'spoiler', 'illegal', 'other')),
  details text check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  handled_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index on public.reports (status, created_at);

create table public.moderation_log (
  id bigint generated always as identity primary key,
  staff_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  target_type text not null,
  target_id uuid not null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  actor_id uuid references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

-- ---------- 2. Fonctions utilitaires ----------

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger trg_watch_entries_updated before update on public.watch_entries
  for each row execute function public.set_updated_at();
create trigger trg_posts_updated before update on public.posts
  for each row execute function public.set_updated_at();

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = (select auth.uid()));
$$;

-- Y a-t-il un blocage (dans un sens ou l'autre) entre moi et cet utilisateur ?
create function public.is_blocked_with(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = other)
       or (b.blocker_id = other and b.blocked_id = (select auth.uid()))
  );
$$;

create function public.is_following(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.follows f
    where f.follower_id = (select auth.uid()) and f.followee_id = target and f.status = 'accepted'
  );
$$;

-- Puis-je voir le contenu de cet auteur ? (vis = 'public' ou 'followers')
create function public.can_see_content(author uuid, vis text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  author_private boolean;
begin
  if me is null then return false; end if;
  if author = me then return true; end if;
  if public.is_blocked_with(author) then return false; end if;
  if public.is_staff() then return true; end if;
  select is_private into author_private from public.profiles where id = author;
  if author_private is null then return false; end if;
  if vis = 'public' and not author_private then return true; end if;
  return public.is_following(author);
end $$;

create function public.can_see_post(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.posts p
    where p.id = pid
      and (not p.is_hidden or p.author_id = (select auth.uid()) or public.is_staff())
      and public.can_see_content(p.author_id, p.visibility)
  );
$$;

create function public.current_tier(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when e.tier = 'free' then 'free'
      when e.status in ('active', 'grace_period')
           and (e.expires_at is null or e.expires_at > now()) then e.tier
      when e.status = 'cancelled' and e.expires_at > now() then e.tier
      else 'free'
    end
    from public.entitlements e where e.user_id = uid
  ), 'free');
$$;

-- ---------- 3. Triggers ----------

-- Création automatique du profil à l'inscription
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username)
  values (new.id, 'user_' || substr(replace(new.id::text, '-', ''), 1, 10));
  insert into public.user_stats (user_id) values (new.id);
  insert into public.entitlements (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Suivre : interdit si blocage ; en attente si le profil est privé
create function public.follows_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare priv boolean;
begin
  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = new.follower_id and b.blocked_id = new.followee_id)
       or (b.blocker_id = new.followee_id and b.blocked_id = new.follower_id)
  ) then
    raise exception 'action non autorisée';
  end if;
  select is_private into priv from public.profiles where id = new.followee_id;
  if priv is null then raise exception 'utilisateur introuvable'; end if;
  new.status := case when priv then 'pending' else 'accepted' end;
  return new;
end $$;

create trigger trg_follows_before_insert before insert on public.follows
  for each row execute function public.follows_before_insert();

create function public.follows_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, type, actor_id)
  values (new.followee_id,
          case when new.status = 'pending' then 'follow_request' else 'follow' end,
          new.follower_id);
  return new;
end $$;

create trigger trg_follows_after_insert after insert on public.follows
  for each row execute function public.follows_after_insert();

-- Bloquer supprime les relations d'amitié dans les deux sens
create function public.blocks_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return new;
end $$;

create trigger trg_blocks_after_insert after insert on public.blocks
  for each row execute function public.blocks_after_insert();

create function public.comments_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare post_author uuid;
begin
  select author_id into post_author from public.posts where id = new.post_id;
  if post_author is not null and post_author <> new.author_id then
    insert into public.notifications (user_id, type, actor_id, payload)
    values (post_author, 'comment', new.author_id, jsonb_build_object('post_id', new.post_id));
  end if;
  return new;
end $$;

create trigger trg_comments_after_insert after insert on public.comments
  for each row execute function public.comments_after_insert();

-- ---------- 4. Fonctions appelables par l'app ----------

-- Connexion quotidienne : met à jour la série et donne 5 XP, une fois par jour.
-- La date est calculée par le serveur (UTC) : impossible de tricher depuis l'app.
create function public.checkin() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  today date := (now() at time zone 'utc')::date;
  s public.user_stats%rowtype;
  new_streak integer;
  gained integer := 0;
begin
  if me is null then raise exception 'non authentifié'; end if;
  select * into s from public.user_stats where user_id = me for update;
  if s.last_active_date = today then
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

-- Modération : masquer ou réafficher un contenu (personnel uniquement, avec journal)
create function public.moderate_content(p_type text, p_id uuid, p_hide boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'accès refusé'; end if;
  if p_type = 'post' then
    update public.posts set is_hidden = p_hide where id = p_id;
  elsif p_type = 'comment' then
    update public.comments set is_hidden = p_hide where id = p_id;
  else
    raise exception 'type inconnu';
  end if;
  insert into public.moderation_log (staff_id, action, target_type, target_id)
  values ((select auth.uid()), case when p_hide then 'hide' else 'unhide' end, p_type, p_id);
end $$;

-- ---------- 5. Row Level Security ----------

alter table public.profiles       enable row level security;
alter table public.user_roles     enable row level security;
alter table public.entitlements   enable row level security;
alter table public.user_stats     enable row level security;
alter table public.xp_events      enable row level security;
alter table public.titles         enable row level security;
alter table public.watch_entries  enable row level security;
alter table public.follows        enable row level security;
alter table public.blocks         enable row level security;
alter table public.posts          enable row level security;
alter table public.comments       enable row level security;
alter table public.reactions      enable row level security;
alter table public.reports        enable row level security;
alter table public.moderation_log enable row level security;
alter table public.notifications  enable row level security;

-- user_roles : aucune politique = aucun accès client (serveur uniquement)

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or not public.is_blocked_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy entitlements_select on public.entitlements for select to authenticated
  using (user_id = (select auth.uid()));

create policy stats_select on public.user_stats for select to authenticated
  using (user_id = (select auth.uid()) or public.can_see_content(user_id, 'public'));

create policy xp_events_select on public.xp_events for select to authenticated
  using (user_id = (select auth.uid()));

create policy titles_select on public.titles for select to authenticated using (true);

create policy watch_select on public.watch_entries for select to authenticated
  using (user_id = (select auth.uid()) or public.can_see_content(user_id, 'public'));
create policy watch_insert on public.watch_entries for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy watch_update on public.watch_entries for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy watch_delete on public.watch_entries for delete to authenticated
  using (user_id = (select auth.uid()));

create policy follows_select on public.follows for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()));
create policy follows_update on public.follows for update to authenticated
  using (followee_id = (select auth.uid()))
  with check (followee_id = (select auth.uid()) and status = 'accepted');
create policy follows_delete on public.follows for delete to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));

create policy blocks_select on public.blocks for select to authenticated
  using (blocker_id = (select auth.uid()));
create policy blocks_insert on public.blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()));
create policy blocks_delete on public.blocks for delete to authenticated
  using (blocker_id = (select auth.uid()));

create policy posts_select on public.posts for select to authenticated
  using (
    (not is_hidden or author_id = (select auth.uid()) or public.is_staff())
    and public.can_see_content(author_id, visibility)
  );
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()));
create policy posts_update on public.posts for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = (select auth.uid()));

create policy comments_select on public.comments for select to authenticated
  using (
    public.can_see_post(post_id)
    and (not is_hidden or author_id = (select auth.uid()) or public.is_staff())
    and (author_id = (select auth.uid()) or not public.is_blocked_with(author_id))
  );
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_see_post(post_id));
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = (select auth.uid()));

create policy reactions_select on public.reactions for select to authenticated
  using (public.can_see_post(post_id));
create policy reactions_insert on public.reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_see_post(post_id));
create policy reactions_update on public.reactions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy reactions_delete on public.reactions for delete to authenticated
  using (user_id = (select auth.uid()));

create policy reports_select on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or public.is_staff());
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
create policy reports_update on public.reports for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy modlog_select on public.moderation_log for select to authenticated
  using (public.is_staff());

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------- 6. Droits explicites (le strict minimum) ----------

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.profiles, public.entitlements, public.user_stats, public.xp_events,
  public.titles, public.blocks, public.comments, public.notifications,
  public.moderation_log, public.reactions, public.reports, public.posts,
  public.watch_entries, public.follows to authenticated;

grant update (username, display_name, avatar_url, bio, is_private, locale)
  on public.profiles to authenticated;

grant insert (user_id, title_id, status, rating, review, contains_spoilers, started_at, completed_at)
  on public.watch_entries to authenticated;
grant update (status, rating, review, contains_spoilers, started_at, completed_at)
  on public.watch_entries to authenticated;
grant delete on public.watch_entries to authenticated;

grant insert (follower_id, followee_id) on public.follows to authenticated;
grant update (status) on public.follows to authenticated;
grant delete on public.follows to authenticated;

grant insert (blocker_id, blocked_id) on public.blocks to authenticated;
grant delete on public.blocks to authenticated;

grant insert (author_id, kind, body, title_id, contains_spoilers, visibility)
  on public.posts to authenticated;
grant update (body, contains_spoilers, visibility) on public.posts to authenticated;
grant delete on public.posts to authenticated;

grant insert (post_id, author_id, body) on public.comments to authenticated;
grant delete on public.comments to authenticated;

grant insert (user_id, post_id, kind) on public.reactions to authenticated;
grant update (kind) on public.reactions to authenticated;
grant delete on public.reactions to authenticated;

grant insert (reporter_id, target_type, target_id, reason, details) on public.reports to authenticated;
grant update (status, handled_by) on public.reports to authenticated;

grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;

grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_blocked_with(uuid) to authenticated;
grant execute on function public.is_following(uuid) to authenticated;
grant execute on function public.can_see_content(uuid, text) to authenticated;
grant execute on function public.can_see_post(uuid) to authenticated;
-- current_tier(uuid) reste réservée au serveur (clé service) : les clients lisent leur propre ligne "entitlements".
grant execute on function public.checkin() to authenticated;
grant execute on function public.moderate_content(text, uuid, boolean) to authenticated;
