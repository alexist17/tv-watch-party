-- =====================================================================
-- TV WATCH PARTY - Schéma partie 6 : réponses, réactions aux commentaires, tri
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS les fichiers 01 à 05.
-- Ce fichier peut être lancé plusieurs fois sans erreur.
-- Il ne supprime aucun commentaire ni aucune réaction.
-- Il remplace certaines règles de sécurité du fichier 05 : Supabase peut donc
-- afficher un avertissement, c'est normal.
-- ATTENTION : après ce fichier, ne relance plus le fichier 05 (il remettrait
-- ses anciennes règles). Si c'est arrivé, relance simplement ce fichier 06.
-- =====================================================================

begin;

-- ---------- 1. Répondre à un commentaire ----------
-- "parent_id" = le commentaire auquel on répond (vide pour un commentaire normal).
-- Si un commentaire est supprimé, ses réponses le sont aussi.
alter table public.comments
  add column if not exists parent_id uuid references public.comments(id) on delete cascade;
create index if not exists comments_parent_idx on public.comments (parent_id, created_at);

-- Puis-je voir le commentaire d'origine ? S'il est masqué ou si son auteur est
-- bloqué (dans un sens ou l'autre), ses réponses disparaissent avec lui.
create or replace function public.can_see_parent(p_comment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.comments c
    where c.id = p_comment_id
      and (c.author_id = (select auth.uid())
           or ((not c.is_hidden or public.is_staff()) and not public.is_blocked_with(c.author_id)))
  );
$$;

-- Contrôle chaque réponse : le commentaire d'origine doit exister, être visible
-- et appartenir à la même discussion. Un seul niveau de réponses.
create or replace function public.comments_check_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is null then return new; end if;
  if not exists (
    select 1 from public.comments c
    where c.id = new.parent_id
      and c.parent_id is null
      and not c.is_hidden
      and c.post_id is not distinct from new.post_id
      and c.episode_id is not distinct from new.episode_id
      and c.title_id is not distinct from new.title_id
      and public.can_see_parent(c.id)
  ) then
    raise exception 'Ce commentaire n''est plus disponible.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_comments_check_parent on public.comments;
create trigger trg_comments_check_parent before insert on public.comments
  for each row execute function public.comments_check_parent();

-- ---------- 2. Réagir à un commentaire ----------
-- La table "reactions" peut maintenant viser aussi un commentaire.
alter table public.reactions
  add column if not exists comment_id uuid references public.comments(id) on delete cascade;

alter table public.reactions drop constraint if exists reactions_one_target;
alter table public.reactions add constraint reactions_one_target
  check (num_nonnulls(post_id, episode_id, title_id, comment_id) = 1);

-- Une seule réaction par personne et par commentaire
create unique index if not exists reactions_user_comment_key on public.reactions (user_id, comment_id);
create index if not exists reactions_comment_idx on public.reactions (comment_id);

-- On ajoute le pouce vers le bas ("dislike") aux réactions possibles.
alter table public.reactions drop constraint if exists reactions_kind_check;
alter table public.reactions add constraint reactions_kind_check
  check (kind in ('like', 'dislike', 'love', 'laugh', 'wow', 'sad', 'fire'));

-- ---------- 3. Les totaux ----------
-- "security invoker" = ces fonctions respectent les règles (RLS) de la personne
-- qui les appelle : on ne compte que ce qu'elle a le droit de voir.

create or replace function public.comment_reaction_counts(p_comment_ids uuid[])
returns table (comment_id uuid, kind text, total integer, mine boolean)
language sql stable security invoker set search_path = '' as $$
  select r.comment_id, r.kind, count(*)::integer, bool_or(r.user_id = (select auth.uid()))
  from public.reactions r
  where r.comment_id = any (p_comment_ids)
  group by r.comment_id, r.kind;
$$;

-- La liste des commentaires, 30 par 30, avec leur nombre de réponses et de réactions.
-- p_sort = 'popular' : ceux qui ont le plus de réactions et de réponses d'abord ;
-- sinon : les plus récents d'abord.
create or replace function public.list_comments(
  p_episode_id uuid default null, p_title_id uuid default null,
  p_sort text default 'recent', p_offset integer default 0)
returns table (id uuid, author_id uuid, username text, body text, is_hidden boolean,
               created_at timestamptz, replies integer, reactions integer)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.author_id, p.username, l.body, l.is_hidden, l.created_at, l.replies, l.reactions
  from (
    select c.*,
           (select count(*)::integer from public.comments a where a.parent_id = c.id) as replies,
           (select count(*)::integer from public.reactions x where x.comment_id = c.id) as reactions
    from public.comments c
    where (c.episode_id = p_episode_id or c.title_id = p_title_id) and c.parent_id is null
  ) l
  left join public.profiles p on p.id = l.author_id
  order by case when p_sort = 'popular' then l.replies + l.reactions end desc nulls last,
           l.created_at desc, l.id
  limit 30 offset greatest(p_offset, 0);
$$;

-- Le compteur affiché avant d'avoir vu : toujours UN NOMBRE, rien d'autre.
-- Il compte aussi les réponses, sauf si leur commentaire d'origine est masqué
-- ou écrit par une personne bloquée.
create or replace function public.discussion_count(p_episode_id uuid default null, p_title_id uuid default null)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.comments c
  left join public.comments parent on parent.id = c.parent_id
  where (select auth.uid()) is not null
    and (c.episode_id = p_episode_id or c.title_id = p_title_id)
    and not c.is_hidden
    and not coalesce(parent.is_hidden, false)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = (select auth.uid()) and b.blocked_id in (c.author_id, parent.author_id))
         or (b.blocked_id = (select auth.uid()) and b.blocker_id in (c.author_id, parent.author_id))
    );
$$;

-- ---------- 4. Sécurité par ligne (RLS) ----------

-- Lire un commentaire : mêmes règles que le fichier 05, et pour une réponse,
-- il faut aussi pouvoir voir le commentaire d'origine.
drop policy if exists comments_select on public.comments;
create policy comments_select on public.comments for select to authenticated
  using (
    case when post_id is not null then public.can_see_post(post_id)
         else public.has_seen(episode_id, title_id) or public.is_staff() end
    and (not is_hidden or author_id = (select auth.uid()) or public.is_staff())
    and (author_id = (select auth.uid()) or not public.is_blocked_with(author_id))
    and (parent_id is null or public.can_see_parent(parent_id))
  );

-- Réactions à un commentaire : il faut pouvoir lire ce commentaire. La base
-- applique toute seule la règle "comments_select" ci-dessus.
drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions for select to authenticated
  using (
    case when comment_id is not null then
           exists (select 1 from public.comments c where c.id = reactions.comment_id)
         when post_id is not null then public.can_see_post(post_id)
         else public.has_seen(episode_id, title_id) or public.is_staff() end
    and (user_id = (select auth.uid()) or not public.is_blocked_with(user_id))
  );

-- Pour réagir, il faut en plus avoir vu l'épisode ou le film.
drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and case when comment_id is not null then
               exists (select 1 from public.comments c where c.id = reactions.comment_id
                       and (c.post_id is not null or public.has_seen(c.episode_id, c.title_id)))
             when post_id is not null then public.can_see_post(post_id)
             else public.has_seen(episode_id, title_id) end
  );

drop policy if exists reactions_update on public.reactions;
create policy reactions_update on public.reactions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and case when comment_id is not null then
               exists (select 1 from public.comments c where c.id = reactions.comment_id
                       and (c.post_id is not null or public.has_seen(c.episode_id, c.title_id)))
             when post_id is not null then public.can_see_post(post_id)
             else public.has_seen(episode_id, title_id) end
  );

-- ---------- 5. Droits (le strict minimum) ----------
grant insert (parent_id) on public.comments to authenticated;
grant insert (comment_id) on public.reactions to authenticated;

revoke execute on function
  public.can_see_parent(uuid), public.comments_check_parent(), public.comment_reaction_counts(uuid[]),
  public.list_comments(uuid, uuid, text, integer), public.discussion_count(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.can_see_parent(uuid), public.comment_reaction_counts(uuid[]),
  public.list_comments(uuid, uuid, text, integer), public.discussion_count(uuid, uuid)
  to authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule : ces requêtes ne changent rien)
-- Supabase affiche seulement le résultat de la dernière requête : après
-- Run, tu verras donc le résumé (vérification B).
-- Pour voir A : sélectionne son texte à la souris, puis Run.
-- =====================================================================

-- ---------- A. Les fonctions de ce fichier ----------
-- Attendu : 5 lignes. "search_path_fixe" toujours à true,
-- "visiteur_non_connecte" toujours à false, et "utilisateur_connecte" à true
-- partout sauf pour comments_check_parent (réservée à la base).
select p.oid::regprocedure as fonction,
       exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%') as search_path_fixe,
       has_function_privilege('anon', p.oid, 'execute')          as visiteur_non_connecte,
       has_function_privilege('authenticated', p.oid, 'execute') as utilisateur_connecte
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('can_see_parent', 'comments_check_parent', 'comment_reaction_counts',
                    'list_comments', 'discussion_count')
order by 1;

-- ---------- B. Résumé ----------
-- Attendu : "OK" sur les cinq lignes.
select '1. On peut répondre à un commentaire' as controle,
       case when has_column_privilege('authenticated', 'public.comments', 'parent_id', 'insert')
             and exists (select 1 from pg_trigger where tgname = 'trg_comments_check_parent' and tgenabled = 'O')
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. On peut réagir à un commentaire',
       case when has_column_privilege('authenticated', 'public.reactions', 'comment_id', 'insert')
             and (select pg_get_constraintdef(oid) like '%dislike%' from pg_constraint
                  where conname = 'reactions_kind_check')
            then 'OK' else 'PROBLÈME' end
union all
select '3. La protection anti-spoil est toujours active',
       case when (select count(*) from pg_policies
                  where schemaname = 'public'
                    and policyname in ('comments_select', 'comments_insert', 'reactions_select',
                                       'reactions_insert', 'reactions_update')
                    and coalesce(qual, '') || coalesce(with_check, '') like '%has_seen%') = 5
            then 'OK' else 'PROBLÈME' end
union all
select '4. Les réponses suivent leur commentaire d''origine',
       case when (select qual like '%can_see_parent%' from pg_policies
                  where schemaname = 'public' and policyname = 'comments_select')
            then 'OK' else 'PROBLÈME' end
union all
select '5. Fonctions : search_path fixe, fermées aux visiteurs',
       case when (select count(*) from pg_proc p
                  where p.pronamespace = 'public'::regnamespace
                    and p.proname in ('can_see_parent', 'comments_check_parent', 'comment_reaction_counts',
                                      'list_comments', 'discussion_count')
                    and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')
                    and not has_function_privilege('anon', p.oid, 'execute')) = 5
            then 'OK' else 'PROBLÈME : voir la vérification A' end
order by controle;
