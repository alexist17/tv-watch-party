// Tests de sécurité des commentaires et réactions.
// Lancer avec : npm run test:db
//
// Ils créent une base PostgreSQL temporaire en mémoire et y appliquent les vrais
// fichiers de supabase/migrations. La vraie base Supabase n'est jamais contactée.
// Chaque demande est faite directement à la base, comme le ferait un tricheur
// qui n'utiliserait pas l'application.

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const MIGRATIONS = new URL('../migrations/', import.meta.url);
const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();
const readSql = (name) => readFileSync(new URL(name, MIGRATIONS), 'utf8');

const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const MODO = '33333333-3333-3333-3333-333333333333';
const EP1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const EP2 = 'aaaaaaaa-0000-0000-0000-000000000002';
const SERIE = 'bbbbbbbb-0000-0000-0000-000000000001';
const FILM = 'bbbbbbbb-0000-0000-0000-000000000002';

let db;

// Imite une base Supabase vide : rôles, comptes, et droits larges par défaut.
async function createDatabase() {
  const base = new PGlite();
  await base.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const name of files) await base.exec(readSql(name));
  await base.exec(`
    insert into auth.users (id) values ('${ALICE}'), ('${BOB}'), ('${MODO}');
    insert into public.user_roles values ('${MODO}', 'moderator');
    insert into public.titles (id, external_id, media_type, title)
      values ('${SERIE}', 'tv:1', 'tv', 'Série'), ('${FILM}', 'movie:1', 'movie', 'Film');
    insert into public.episodes (id, title_id, external_id, season_number, episode_number, name)
      values ('${EP1}', '${SERIE}', '1', 1, 1, 'Un'), ('${EP2}', '${SERIE}', '2', 1, 2, 'Deux');
  `);
  return base;
}

// Exécute une requête comme une personne connectée (ou un visiteur si user est null).
async function as(user, sql) {
  await db.exec(`select set_config('app.uid', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec('reset role');
  }
}

const sees = (user, episode = EP1) => as(user, `insert into public.episode_entries (user_id, episode_id) values ('${user}', '${episode}')`);
const unsees = (user) => as(user, `delete from public.episode_entries where user_id = '${user}'`);
const comment = (user, body = 'Spoiler : il meurt', episode = EP1) =>
  as(user, `insert into public.comments (author_id, episode_id, body) values ('${user}', '${episode}', '${body}')`);
const react = (user, kind = 'wow', episode = EP1) =>
  as(user, `insert into public.reactions (user_id, episode_id, kind) values ('${user}', '${episode}', '${kind}')`);
const comments = (user) => as(user, 'select * from public.comments');
const reactions = (user) => as(user, 'select * from public.reactions');
const totals = (user) => as(user, `select * from public.reaction_counts('${EP1}')`);
const count = async (user) => (await as(user, `select public.discussion_count('${EP1}') as n`))[0].n;
const block = (user, other) => as(user, `insert into public.blocks (blocker_id, blocked_id) values ('${user}', '${other}')`);

const DENIED = /permission denied/;
const RLS = /row-level security/;
const TOO_FAST = /trop vite/;

// La règle la plus importante, écrite une fois pour pouvoir être testée elle-même.
async function assertBobSeesNothing() {
  assert.equal((await comments(BOB)).length, 0, 'Bob lit des commentaires sans avoir vu');
  assert.equal((await reactions(BOB)).length, 0, 'Bob lit des réactions sans avoir vu');
  assert.equal((await totals(BOB)).length, 0, 'Bob lit les totaux sans avoir vu');
}

// La base est préparée une fois, puis chaque test travaille sur sa propre copie.
const model = await createDatabase();

beforeEach(async () => {
  db = await model.clone();
});

afterEach(() => db.close());

describe('Anti-spoil', () => {
  beforeEach(async () => {
    await sees(ALICE);
    await comment(ALICE);
    await react(ALICE);
  });

  test('PREUVE : sans avoir vu l’épisode, on ne lit ni commentaire ni réaction', async () => {
    assert.equal((await comments(ALICE)).length, 1); // le commentaire existe bien
    await assertBobSeesNothing();

    await sees(BOB, EP2); // avoir vu un AUTRE épisode ne suffit pas
    await assertBobSeesNothing();

    await sees(BOB);
    assert.equal((await comments(BOB)).length, 1);
    assert.equal((await reactions(BOB)).length, 1);

    await unsees(BOB);
    await assertBobSeesNothing();
  });

  test('test du test : sans la protection, la preuve échoue', async () => {
    await db.exec(`drop policy comments_select on public.comments;
      create policy comments_select on public.comments for select to authenticated using (true)`);
    await assert.rejects(assertBobSeesNothing, /Bob lit des commentaires/);
  });

  test('test du test : pareil pour les réactions', async () => {
    await db.exec(`drop policy reactions_select on public.reactions;
      create policy reactions_select on public.reactions for select to authenticated using (true)`);
    await assert.rejects(assertBobSeesNothing, /Bob lit des réactions/);
  });

  test('sans avoir vu, on ne peut ni commenter ni réagir', async () => {
    await assert.rejects(comment(BOB), RLS);
    await assert.rejects(react(BOB), RLS);
  });

  test('après avoir décoché l’épisode, on ne peut plus changer sa réaction', async () => {
    await unsees(ALICE);
    await assert.rejects(as(ALICE, `update public.reactions set kind = 'fire'`), RLS);
  });

  test('on ne peut pas écrire au nom de quelqu’un d’autre', async () => {
    await sees(BOB);
    await assert.rejects(as(BOB, `insert into public.comments (author_id, episode_id, body) values ('${ALICE}', '${EP1}', 'x')`), RLS);
    await assert.rejects(as(BOB, `insert into public.reactions (user_id, episode_id, kind) values ('${ALICE}', '${EP1}', 'sad')`), RLS);
  });

  test('on ne peut pas toucher aux commentaires et réactions des autres', async () => {
    await sees(BOB);
    await as(BOB, 'delete from public.comments');
    await as(BOB, 'delete from public.reactions');
    await as(BOB, `update public.reactions set kind = 'sad'`);
    assert.equal((await comments(ALICE)).length, 1);
    assert.equal((await reactions(ALICE))[0].kind, 'wow');
    await assert.rejects(as(BOB, `update public.comments set body = 'x'`), DENIED);
  });

  test('un modérateur voit les commentaires sans avoir vu l’épisode', async () => {
    assert.equal((await comments(MODO)).length, 1);
  });
});

describe('Films', () => {
  const filmComment = (user, title = FILM) =>
    as(user, `insert into public.comments (author_id, title_id, body) values ('${user}', '${title}', 'Super')`);
  const track = (user, title, status) =>
    as(user, `insert into public.watch_entries (user_id, title_id, status) values ('${user}', '${title}', '${status}')`);

  test('un film dans la watchlist ne suffit pas, il faut l’avoir vu', async () => {
    await track(ALICE, FILM, 'completed');
    await filmComment(ALICE);
    await track(BOB, FILM, 'watchlist');
    assert.equal((await comments(BOB)).length, 0);
    await assert.rejects(filmComment(BOB), RLS);
    await as(BOB, `update public.watch_entries set status = 'completed' where user_id = '${BOB}'`);
    assert.equal((await comments(BOB)).length, 1);
  });

  test('une série ne se commente pas globalement', async () => {
    await track(ALICE, SERIE, 'completed');
    await assert.rejects(filmComment(ALICE, SERIE), RLS);
  });
});

describe('Compteur affiché avant d’avoir vu', () => {
  test('il renvoie uniquement un nombre', async () => {
    await sees(ALICE);
    await comment(ALICE);
    await comment(ALICE, 'Encore');
    const rows = await as(BOB, `select * from public.discussion_count('${EP1}')`);
    assert.deepEqual(rows, [{ discussion_count: 2 }]);
    assert.equal((await as(BOB, `select public.discussion_count('${EP2}') as n`))[0].n, 0);
  });

  test('il exclut les commentaires masqués', async () => {
    await sees(ALICE);
    await comment(ALICE);
    const [{ id }] = await comments(ALICE);
    await as(MODO, `select public.moderate_content('comment', '${id}', true)`);
    assert.equal(await count(BOB), 0);
  });

  for (const [name, blocker, blocked] of [['Bob a bloqué Alice', BOB, ALICE], ['Alice a bloqué Bob', ALICE, BOB]]) {
    test(`il exclut les personnes bloquées (${name})`, async () => {
      await sees(ALICE);
      await comment(ALICE);
      assert.equal(await count(BOB), 1);
      await block(blocker, blocked);
      assert.equal(await count(BOB), 0);
    });
  }
});

describe('Visiteur non connecté', () => {
  test('PREUVE : il ne reçoit ni commentaire, ni réaction, ni compteur', async () => {
    await sees(ALICE);
    await comment(ALICE);
    await react(ALICE);
    await assert.rejects(comments(null), DENIED);
    await assert.rejects(reactions(null), DENIED);
    await assert.rejects(count(null), DENIED);
    await assert.rejects(totals(null), DENIED);
    await assert.rejects(as(null, 'select * from public.my_blocked_users()'), DENIED);
    await assert.rejects(as(null, `select public.has_seen('${EP1}', null)`), DENIED);
  });

  test('même avec des droits donnés par erreur, il ne reçoit rien', async () => {
    await sees(ALICE);
    await comment(ALICE);
    await react(ALICE);
    await db.exec(`grant select on public.comments, public.reactions to anon;
      grant execute on function public.discussion_count(uuid, uuid) to anon`);
    assert.equal((await comments(null)).length, 0);
    assert.equal((await reactions(null)).length, 0);
    assert.equal(await count(null), 0);
  });
});

describe('Blocage, dans les deux sens', () => {
  beforeEach(async () => {
    for (const user of [ALICE, BOB]) {
      await sees(user);
      await comment(user, 'Bonjour');
      await react(user);
    }
    assert.equal((await comments(BOB)).length, 2);
    assert.equal((await reactions(BOB)).length, 2);
  });

  for (const [name, blocker, blocked] of [['Alice bloque Bob', ALICE, BOB], ['Bob bloque Alice', BOB, ALICE]]) {
    test(`${name} : aucun des deux ne voit les commentaires de l’autre`, async () => {
      await block(blocker, blocked);
      for (const user of [ALICE, BOB]) {
        assert.deepEqual((await comments(user)).map((row) => row.author_id), [user]);
      }
    });

    test(`${name} : aucun des deux ne voit les réactions de l’autre`, async () => {
      await block(blocker, blocked);
      for (const user of [ALICE, BOB]) {
        assert.deepEqual((await reactions(user)).map((row) => row.user_id), [user]);
        assert.deepEqual(await totals(user), [{ kind: 'wow', total: 1, mine: true }]);
      }
    });
  }

  test('on retrouve ses personnes bloquées, et on peut les débloquer', async () => {
    await block(ALICE, BOB);
    assert.deepEqual((await as(ALICE, 'select user_id from public.my_blocked_users()')), [{ user_id: BOB }]);
    assert.equal((await as(BOB, 'select * from public.my_blocked_users()')).length, 0); // Bob ne sait pas
    await as(ALICE, `delete from public.blocks where blocked_id = '${BOB}'`);
    assert.equal((await comments(ALICE)).length, 2);
  });
});

describe('Modération et signalements', () => {
  const report = (user, id, reason, details = 'null') =>
    as(user, `insert into public.reports (reporter_id, target_type, target_id, reason, details)
              values ('${user}', 'comment', '${id}', '${reason}', ${details})`);

  test('un commentaire masqué disparaît pour les autres', async () => {
    await sees(ALICE);
    await sees(BOB);
    await comment(ALICE);
    const [{ id }] = await comments(ALICE);
    await assert.rejects(as(BOB, `select public.moderate_content('comment', '${id}', true)`), /accès refusé/);
    await as(MODO, `select public.moderate_content('comment', '${id}', true)`);
    assert.equal((await comments(BOB)).length, 0);
    assert.equal((await comments(ALICE)).length, 1);
    assert.equal((await comments(MODO)).length, 1);
  });

  test('signaler : motif obligatoire, précision pour « autre », une seule fois', async () => {
    await sees(ALICE);
    await comment(ALICE);
    const [{ id }] = await comments(ALICE);
    await report(BOB, id, 'spoiler');
    await assert.rejects(report(BOB, id, 'spam'), /duplicate key/);
    await assert.rejects(report(ALICE, id, 'other'), /reports_other_needs_details/);
    await assert.rejects(report(ALICE, id, 'other', `'  '`), /reports_other_needs_details/);
    await assert.rejects(report(ALICE, id, 'inconnu'), /check constraint/);
    await report(ALICE, id, 'other', `'Une explication'`);
    assert.equal((await as(BOB, 'select * from public.reports')).length, 1); // seulement le sien
    assert.equal((await as(MODO, 'select * from public.reports')).length, 2);
  });
});

describe('Limites', () => {
  // Fait vieillir les traces, comme si le temps avait passé.
  const wait = (duration) => db.exec(`update public.rate_events set created_at = created_at - interval '${duration}'`);
  const events = async () => (await db.query('select count(*)::int as n from public.rate_events')).rows[0].n;

  beforeEach(async () => {
    await sees(ALICE);
  });

  test('longueur : 1000 caractères au maximum, et pas de commentaire vide', async () => {
    await comment(ALICE, 'a'.repeat(1000));
    await assert.rejects(comment(ALICE, 'a'.repeat(1001)), /check constraint/);
    await assert.rejects(comment(ALICE, ''), /check constraint/);
    await assert.rejects(comment(ALICE, ' \n '), /comments_not_blank/);
  });

  test('un commentaire vise une seule chose', async () => {
    await assert.rejects(as(ALICE, `insert into public.comments (author_id, episode_id, title_id, body)
      values ('${ALICE}', '${EP1}', '${FILM}', 'x')`), /comments_one_target/);
  });

  test('5 commentaires par minute, même en les supprimant', async () => {
    for (let i = 0; i < 5; i++) await comment(ALICE, `n${i}`);
    await assert.rejects(comment(ALICE), TOO_FAST);
    await as(ALICE, `delete from public.comments where author_id = '${ALICE}'`);
    await assert.rejects(comment(ALICE), TOO_FAST);

    await sees(BOB); // la limite d'Alice ne gêne pas Bob
    await comment(BOB);

    await wait('61 seconds');
    await comment(ALICE);
  });

  test('un envoi groupé ne contourne pas la limite', async () => {
    const values = Array.from({ length: 6 }, (_, i) => `('${ALICE}', '${EP1}', 'n${i}')`).join(',');
    await assert.rejects(as(ALICE, `insert into public.comments (author_id, episode_id, body) values ${values}`), TOO_FAST);
    assert.equal((await comments(ALICE)).length, 0);
  });

  test('60 commentaires par heure', async () => {
    for (let i = 0; i < 60; i++) {
      if (i > 0 && i % 5 === 0) await wait('61 seconds');
      await comment(ALICE, `n${i}`);
    }
    await wait('61 seconds');
    await assert.rejects(comment(ALICE), TOO_FAST);
  });

  test('30 réactions par minute, changements compris', async () => {
    await react(ALICE);
    for (let i = 0; i < 29; i++) await as(ALICE, `update public.reactions set kind = '${i % 2 ? 'fire' : 'sad'}'`);
    await assert.rejects(as(ALICE, `update public.reactions set kind = 'like'`), TOO_FAST);
  });

  test('une seule réaction par personne et par épisode', async () => {
    await react(ALICE);
    await assert.rejects(react(ALICE, 'fire'), /duplicate key/);
  });

  test('la table anti-spam se nettoie toute seule', async () => {
    await db.exec(`insert into public.rate_events (user_id, kind, created_at)
      select '${BOB}', 'comments', now() - interval '2 hours' from generate_series(1, 250)`);
    assert.equal(await events(), 250);
    await comment(ALICE, 'a'); // -100 anciennes, +1 nouvelle
    assert.equal(await events(), 151);
    await comment(ALICE, 'b');
    await comment(ALICE, 'c');
    assert.equal(await events(), 3); // il ne reste que les récentes
  });

  test('la table anti-spam est inaccessible depuis l’app', async () => {
    for (const user of [ALICE, null]) {
      await assert.rejects(as(user, 'select * from public.rate_events'), DENIED);
      await assert.rejects(as(user, 'delete from public.rate_events'), DENIED);
    }
  });
});

describe('Droits des fonctions', () => {
  test('toutes les fonctions de la base : search_path fixe, fermées aux visiteurs', async () => {
    const { rows } = await db.query(`
      select p.oid::regprocedure::text as name,
             coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%' as fixed,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated
      from pg_proc p where p.pronamespace = 'public'::regnamespace`);
    assert.deepEqual(rows.filter((f) => !f.fixed || f.anon).map((f) => f.name), []);
    assert.equal(rows.find((f) => f.name === 'enforce_rate_limit()').authenticated, false);
  });
});

describe('Fichiers SQL', () => {
  test('le fichier 05 passe deux fois, garde les données et affiche six OK', async () => {
    await sees(ALICE);
    await comment(ALICE);
    await react(ALICE);
    const results = await db.exec(readSql('05_commentaires.sql'));
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(6).fill('OK'));
    assert.equal(results.at(-2).rows.length, 7);
    assert.equal(results.at(-3).rows.length, 5);
    assert.equal((await comments(ALICE)).length, 1);
    assert.equal((await reactions(ALICE)).length, 1);
  });

  test('les anciennes réactions aux publications continuent de marcher', async () => {
    const [{ id }] = await as(ALICE, `insert into public.posts (author_id, body) values ('${ALICE}', 'Salut') returning id`);
    await as(BOB, `insert into public.reactions (user_id, post_id, kind) values ('${BOB}', '${id}', 'like')`);
    await as(BOB, `insert into public.comments (author_id, post_id, body) values ('${BOB}', '${id}', 'Coucou')`);
    assert.equal((await reactions(ALICE)).length, 1);
    assert.equal((await comments(ALICE)).length, 1);
  });
});
