-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9i : pseudo, suppression de compte, favoris
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09h.
-- Ce fichier peut être lancé plusieurs fois sans risque.
--
-- Ce qu'il fait :
--   * le pseudo : 3 à 20 caractères (lettres, chiffres, _ et -), unique sans
--     tenir compte des majuscules, avec un filtre de mots, modifiable tous les
--     30 jours. L'app ne peut plus l'écrire directement ;
--   * un pseudo abandonné reste bloqué 30 jours, sans aucun lien avec la personne ;
--   * le nom affiché (display_name) est fermé à l'app, en lecture et en écriture ;
--   * il compte les essais de suppression de compte (la suppression elle-même est
--     faite par la fonction serveur "delete-account") ;
--   * 50 acteurs préférés au maximum par personne.
--
-- Ce qu'il ne fait PAS : il ne change le pseudo de personne et n'efface rien.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.my_badge_tiers()') is null then
    raise exception 'Lance d''abord le fichier 09h. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Le pseudo ----------
alter table public.profiles add column if not exists username_changed_at timestamptz; -- vide = jamais choisi

alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check check (username ~ '^[A-Za-z0-9_-]{3,20}$');

-- "Alex" et "alex" sont le même pseudo. Cette règle remplace l'ancienne.
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));
alter table public.profiles drop constraint if exists profiles_username_key;

-- Les mots interdits. Tu peux en ajouter ou en enlever dans Table Editor.
--   entier  : seulement si le pseudo est exactement ce mot
--   mot     : si ce mot est dans le pseudo, séparé par _, -, un chiffre ou une majuscule
--   partout : même au milieu d'un autre mot. À réserver aux mots longs : « nique »
--             est dans « unique », « admin » est dans « badminton ».
create table if not exists public.username_words (
  word text primary key check (word ~ '^[a-z]{2,20}$'),
  match text not null check (match in ('entier', 'mot', 'partout'))
);
insert into public.username_words (word, match) values
  -- Mots réservés
  ('admin', 'mot'), ('superadmin', 'mot'), ('administrateur', 'partout'), ('administrator', 'partout'),
  ('moderateur', 'partout'), ('moderatrice', 'partout'), ('moderator', 'partout'), ('modo', 'mot'),
  ('support', 'mot'), ('staff', 'mot'), ('officiel', 'mot'), ('official', 'mot'),
  ('watchparty', 'partout'), ('tmdb', 'mot'), ('supabase', 'mot'),
  ('equipe', 'entier'), ('team', 'entier'), ('aide', 'entier'), ('help', 'entier'), ('contact', 'entier'),
  ('info', 'entier'), ('securite', 'entier'), ('security', 'entier'), ('root', 'entier'), ('system', 'entier'),
  ('systeme', 'entier'), ('null', 'entier'), ('undefined', 'entier'), ('anonyme', 'entier'), ('inconnu', 'entier'),
  ('supprime', 'entier'), ('joueur', 'entier'), ('joueurmasque', 'entier'), ('ancienmembre', 'entier'),
  -- Insultes et haine : une base, pas une liste complète
  ('con', 'mot'), ('conne', 'mot'), ('connard', 'partout'), ('conard', 'partout'), ('connasse', 'partout'),
  ('salope', 'partout'), ('salaud', 'partout'), ('encule', 'partout'), ('enfoire', 'partout'),
  ('pute', 'mot'), ('putes', 'mot'), ('putain', 'mot'), ('petasse', 'partout'), ('pouffiasse', 'partout'),
  ('batard', 'mot'), ('nique', 'mot'), ('niquer', 'mot'), ('ntm', 'mot'), ('fdp', 'mot'),
  ('merde', 'mot'), ('bite', 'mot'), ('couille', 'partout'), ('cul', 'mot'), ('chatte', 'mot'),
  ('pd', 'mot'), ('pede', 'mot'), ('tapette', 'mot'), ('tarlouze', 'partout'), ('gouine', 'mot'),
  ('negre', 'mot'), ('bougnoule', 'partout'), ('bicot', 'mot'), ('youpin', 'partout'), ('chinetoque', 'partout'),
  ('fuck', 'partout'), ('shit', 'mot'), ('bitch', 'partout'), ('cunt', 'mot'), ('whore', 'mot'), ('slut', 'mot'),
  ('nigger', 'partout'), ('nigga', 'partout'), ('faggot', 'partout'),
  ('nazi', 'partout'), ('hitler', 'partout'), ('daesh', 'partout'), ('violeur', 'partout'), ('pedophile', 'partout')
on conflict (word) do nothing;

-- Met un mot à plat pour le comparer : minuscules, sans _ ni -, 0 lu comme o,
-- 1 comme i, et une lettre répétée trois fois ou plus comptée une fois.
create or replace function public.username_flat(p_text text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
    translate(lower(p_text), '0134578_-', 'oieastb'), '(.)\1{2,}', '\1', 'g');
$$;

create or replace function public.username_forbidden(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  with pieces as (
    -- « ConnardTV_2 » se coupe en Connard, TV et 2
    select piece from regexp_split_to_table(
      regexp_replace(p_username, '([a-z])([A-Z])', '\1_\2', 'g'), '[_-]+') as piece
  ), forms as (
    select public.username_flat(piece) as form from pieces
    union select public.username_flat(regexp_replace(piece, '[0-9]+', '', 'g')) from pieces
    union select public.username_flat(p_username)
    union select public.username_flat(regexp_replace(p_username, '[0-9]+', '', 'g'))
  ), whole as (
    select public.username_flat(p_username) as form
    union select public.username_flat(regexp_replace(p_username, '[0-9]+', '', 'g'))
  )
  -- "user_" est gardé pour les pseudos automatiques.
  select lower(p_username) like 'user\_%' or p_username !~ '[A-Za-z0-9]' or exists (
    select 1 from public.username_words w
    where (w.match = 'entier' and w.word in (select form from whole))
       or (w.match = 'mot' and w.word in (select form from forms))
       or (w.match = 'partout' and exists (select 1 from whole where form like '%' || w.word || '%')));
$$;

-- Les pseudos abandonnés, bloqués 30 jours contre l'usurpation. Aucune colonne
-- ne dit à qui était le pseudo : c'est voulu, pour les comptes supprimés.
create table if not exists public.username_history (
  username text primary key, -- en minuscules
  freed_at timestamptz not null default now()
);

create or replace function public.username_history_clean() returns void
language sql security definer set search_path = '' as $$
  delete from public.username_history where freed_at <= now() - interval '30 days';
$$;

-- Se déclenche à chaque changement de pseudo et à chaque compte supprimé, même
-- depuis le tableau de bord. Un pseudo automatique n'est pas gardé : il contient
-- un morceau de l'identifiant de la personne.
create or replace function public.profiles_free_username() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.username_history_clean();
  if (tg_op = 'DELETE' or lower(new.username) <> lower(old.username)) and lower(old.username) not like 'user\_%' then
    insert into public.username_history (username) values (lower(old.username))
    on conflict (username) do update set freed_at = now();
  end if;
  return null;
end $$;
drop trigger if exists trg_profiles_free_username on public.profiles;
create trigger trg_profiles_free_username after update of username or delete on public.profiles
  for each row execute function public.profiles_free_username();

-- ---------- 2. Les fonctions appelables par l'app ----------
-- Mon pseudo, et la date à partir de laquelle je peux le changer (vide = maintenant).
create or replace function public.my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  perform public.username_history_clean();
  return (
    select jsonb_build_object('status', 'ok', 'username', p.username,
      'chosen', p.username_changed_at is not null,
      'can_change_at', case when p.username_changed_at + interval '30 days' > now()
                            then p.username_changed_at + interval '30 days' end)
    from public.profiles p where p.id = me);
end $$;

-- Choisir mon pseudo. Le premier choix est libre, puis un changement tous les 30 jours.
-- Répond toujours par un "status", sans provoquer d'erreur.
create or replace function public.set_username(p_username text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mine public.profiles%rowtype;
begin
  if me is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if p_username is null or p_username !~ '^[A-Za-z0-9_-]{3,20}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- 10 essais par heure, un seul à la fois. Un essai refusé pour cette raison ne compte pas.
  perform pg_advisory_xact_lock(hashtextextended(me::text || 'pseudo', 0));
  if (select count(*) from public.rate_events r
      where r.user_id = me and r.kind = 'pseudo' and r.created_at > clock_timestamp() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'too_fast');
  end if;
  insert into public.rate_events (user_id, kind, created_at) values (me, 'pseudo', clock_timestamp());

  select * into mine from public.profiles where id = me for update;
  if mine.id is null then return jsonb_build_object('status', 'not_authenticated'); end if;
  if mine.username = p_username then return jsonb_build_object('status', 'ok', 'username', p_username); end if;
  if mine.username_changed_at + interval '30 days' > now() then
    return jsonb_build_object('status', 'too_soon', 'can_change_at', mine.username_changed_at + interval '30 days');
  end if;
  if public.username_forbidden(p_username) then return jsonb_build_object('status', 'forbidden'); end if;

  perform public.username_history_clean();
  if lower(p_username) <> lower(mine.username)
     and exists (select 1 from public.username_history h where h.username = lower(p_username)) then
    return jsonb_build_object('status', 'taken');
  end if;
  begin
    update public.profiles set username = p_username, username_changed_at = now() where id = me;
  exception when unique_violation then
    return jsonb_build_object('status', 'taken'); -- deux personnes au même moment : la base tranche
  end;
  return jsonb_build_object('status', 'ok', 'username', p_username);
end $$;

-- ---------- 3. Suppression de compte : le compteur d'essais ----------
-- Appelée seulement par la fonction serveur "delete-account", avant de vérifier
-- le mot de passe : 5 essais par heure et par personne.
create or replace function public.account_delete_allow(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || 'suppression', 0));
  if (select count(*) from public.rate_events r
      where r.user_id = p_user and r.kind = 'suppression' and r.created_at > clock_timestamp() - interval '1 hour') >= 5 then
    return false;
  end if;
  insert into public.rate_events (user_id, kind, created_at) values (p_user, 'suppression', clock_timestamp());
  return true;
end $$;

-- ---------- 4. 50 acteurs préférés au maximum ----------
create or replace function public.favorite_people_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || 'favoris', 0));
  if (select count(*) from public.favorite_people f where f.user_id = new.user_id and f.person_id <> new.person_id) >= 50 then
    raise exception 'limite_favoris' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_favorite_people_limit on public.favorite_people;
create trigger trg_favorite_people_limit before insert on public.favorite_people
  for each row execute function public.favorite_people_limit();

-- ---------- 5. Sécurité par ligne (RLS) et droits ----------
-- RLS activée sans aucune règle : ces deux tables sont fermées à l'app.
alter table public.username_words   enable row level security;
alter table public.username_history enable row level security;
revoke all on public.username_words, public.username_history from public, anon, authenticated;

-- L'app ne peut plus écrire le pseudo ni le nom affiché, et ne peut plus lire
-- le nom affiché ni la date du dernier changement, même pour son propre compte.
revoke update (username, display_name) on public.profiles from authenticated;
revoke select on public.profiles from authenticated;
grant select (id, username, avatar_url, bio, is_private, locale, created_at, share_tracking, show_badges)
  on public.profiles to authenticated;

revoke execute on function
  public.username_flat(text), public.username_forbidden(text), public.username_history_clean(),
  public.profiles_free_username(), public.favorite_people_limit(),
  public.account_delete_allow(uuid), public.my_account(), public.set_username(text)
  from public, anon, authenticated;
grant execute on function public.my_account(), public.set_username(text) to authenticated;
grant execute on function public.account_delete_allow(uuid) to service_role;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : cette requête ne change rien)
-- Attendu : "OK" sur les neuf lignes.
-- =====================================================================
with roles(name) as (values ('anon'), ('authenticated'))
select '1. L''app ne peut plus écrire le pseudo ni le nom affiché' as controle,
       case when not exists (
              select 1 from roles r cross join (values ('username'), ('display_name'), ('username_changed_at')) as c(name)
              where has_column_privilege(r.name, 'public.profiles', c.name, 'update')
                 or has_column_privilege(r.name, 'public.profiles', c.name, 'insert'))
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. L''app ne peut plus lire le nom affiché ; le pseudo reste lisible',
       case when not has_column_privilege('authenticated', 'public.profiles', 'display_name', 'select')
             and not has_column_privilege('authenticated', 'public.profiles', 'username_changed_at', 'select')
             and has_column_privilege('authenticated', 'public.profiles', 'username', 'select')
             and not has_column_privilege('anon', 'public.profiles', 'username', 'select')
            then 'OK' else 'PROBLÈME' end
union all
select '3. Le pseudo est unique sans tenir compte des majuscules',
       case when (select i.indisunique and i.indisvalid and pg_get_indexdef(i.indexrelid) like '%lower(username)%'
                  from pg_index i where i.indexrelid = 'public.profiles_username_lower_key'::regclass)
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les mots interdits et l''historique sont fermés à l''app',
       case when (select bool_and(c.relrowsecurity) from pg_class c
                  where c.oid in ('public.username_words'::regclass, 'public.username_history'::regclass))
             and not exists (select 1 from pg_policy
                  where polrelid in ('public.username_words'::regclass, 'public.username_history'::regclass))
             and not exists (
              select 1 from roles r cross join (values ('public.username_words'), ('public.username_history')) as t(name)
              where has_table_privilege(r.name, t.name, 'select, insert, update, delete'))
            then 'OK' else 'PROBLÈME' end
union all
select '5. L''historique ne garde que le pseudo et la date',
       case when (select array_agg(a.attname::text order by a.attname) = array['freed_at', 'username']
                  from pg_attribute a where a.attrelid = 'public.username_history'::regclass and a.attnum > 0 and not a.attisdropped)
            then 'OK' else 'PROBLÈME' end
union all
select '6. Seules les deux fonctions prévues sont ouvertes, et search_path est fixe',
       case when (select bool_and(coalesce(p.proconfig::text like '%search_path=%', false)
                     and not has_function_privilege('anon', p.oid, 'execute')
                     and has_function_privilege('authenticated', p.oid, 'execute') = (p.proname in ('my_account', 'set_username')))
                     and count(*) = 8
                  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
                    'username_flat', 'username_forbidden', 'username_history_clean', 'profiles_free_username',
                    'favorite_people_limit', 'account_delete_allow', 'my_account', 'set_username'))
            then 'OK' else 'PROBLÈME' end
union all
select '7. La fonction serveur "delete-account" peut compter les essais',
       case when has_function_privilege('service_role', 'public.account_delete_allow(uuid)', 'execute')
            then 'OK' else 'PROBLÈME' end
union all
select '8. Supprimer un compte efface toutes ses données',
       -- Chaque lien vers un compte efface la ligne, ou vide le nom du modérateur.
       case when not exists (
              select 1 from pg_constraint k
              where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and k.connamespace = 'public'::regnamespace
                and k.confdeltype <> 'c'
                and not (k.confdeltype = 'n' and k.conrelid = 'public.reports'::regclass))
            then 'OK' else 'PROBLÈME' end
union all
select '9. Le plafond des acteurs préférés est en place',
       case when exists (select 1 from pg_trigger
                  where tgrelid = 'public.favorite_people'::regclass and tgname = 'trg_favorite_people_limit' and tgenabled = 'O')
            then 'OK' else 'PROBLÈME' end
order by controle;
