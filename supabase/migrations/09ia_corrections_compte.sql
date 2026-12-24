-- =====================================================================
-- TV WATCH PARTY - Schéma partie 9ia : petites corrections du compte
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 09i. Peut être lancé plusieurs fois sans risque.
--
-- Ce qu'il fait :
--   * le déclencheur des pseudos sépare « compte supprimé » et « pseudo changé » ;
--   * l'avatar n'accepte plus un lien : seulement un avatar de NOTRE liste.
--     La liste est vide pour l'instant, donc personne ne peut en choisir un.
--
-- Ce qu'il efface : un lien d'avatar déjà enregistré, s'il y en a un. L'app n'a
-- jamais proposé d'avatar : un tel lien aurait été écrit sans passer par elle.
-- La bio a déjà une longueur maximale de 300 caractères (fichier 01) : on la contrôle.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.username_history') is null then
    raise exception 'Lance d''abord le fichier 09i. Rien n''a été changé.';
  end if;
end $$;

-- ---------- 1. Le déclencheur des pseudos, en deux branches ----------
create or replace function public.profiles_free_username() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  freed text := lower(old.username);
begin
  perform public.username_history_clean();
  if tg_op = 'DELETE' then
    null; -- compte supprimé : le pseudo est toujours libéré, "new" n'existe pas ici
  elsif lower(new.username) = freed then
    return null; -- seules les majuscules changent : rien n'est libéré
  end if;
  if freed not like 'user\_%' then
    insert into public.username_history (username) values (freed)
    on conflict (username) do update set freed_at = now();
  end if;
  return null;
end $$;

-- ---------- 2. Les avatars : une liste fermée ----------
-- Un lien libre donnerait l'adresse IP des visiteurs au site choisi, et
-- permettrait d'afficher n'importe quelle image. "avatar_url" contient donc
-- maintenant le nom d'un avatar de cette table ; le dessin est dans l'app.
create table if not exists public.avatars (
  id text primary key check (id ~ '^[a-z0-9-]{2,30}$')
);
update public.profiles p set avatar_url = null
where p.avatar_url is not null and not exists (select 1 from public.avatars a where a.id = p.avatar_url);
alter table public.profiles drop constraint if exists profiles_avatar_fkey;
alter table public.profiles add constraint profiles_avatar_fkey
  foreign key (avatar_url) references public.avatars(id) on update cascade on delete set null;

alter table public.avatars enable row level security;
revoke all on public.avatars from public, anon, authenticated;
drop policy if exists avatars_select on public.avatars;
create policy avatars_select on public.avatars for select to authenticated using (true);
grant select on public.avatars to authenticated;

revoke execute on function public.profiles_free_username() from public, anon, authenticated;

commit;

-- =====================================================================
-- VÉRIFICATIONS (lecture seule). Attendu : "OK" sur les quatre lignes.
-- =====================================================================
select '1. Le déclencheur des pseudos est corrigé et fermé à l''app' as controle,
       case when (select prosrc like '%tg_op = ''DELETE'' then%' and proconfig::text like '%search_path=%'
                     and not has_function_privilege('authenticated', oid, 'execute')
                     and not has_function_privilege('anon', oid, 'execute')
                  from pg_proc where oid = 'public.profiles_free_username()'::regprocedure)
             and exists (select 1 from pg_trigger where tgname = 'trg_profiles_free_username'
                  and tgrelid = 'public.profiles'::regclass and tgenabled = 'O')
            then 'OK' else 'PROBLÈME' end as resultat
union all
select '2. Un avatar vient forcément de notre liste',
       case when exists (select 1 from pg_constraint where conname = 'profiles_avatar_fkey' and convalidated
                  and conrelid = 'public.profiles'::regclass and confrelid = 'public.avatars'::regclass)
            then 'OK' else 'PROBLÈME' end
union all
select '3. L''app lit la liste des avatars, sans pouvoir la changer',
       case when (select relrowsecurity from pg_class where oid = 'public.avatars'::regclass)
             and has_table_privilege('authenticated', 'public.avatars', 'select')
             and not has_table_privilege('authenticated', 'public.avatars', 'insert, update, delete, truncate')
             and not has_table_privilege('anon', 'public.avatars', 'select, insert, update, delete, truncate')
            then 'OK' else 'PROBLÈME' end
union all
select '4. La bio est limitée à 300 caractères',
       case when exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass
                  and contype = 'c' and pg_get_constraintdef(oid) like '%char_length(bio) <= 300%')
            then 'OK' else 'PROBLÈME' end
order by controle;
