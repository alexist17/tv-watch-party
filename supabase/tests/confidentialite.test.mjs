// Tests de la confidentialité (fichier SQL 09b).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
const SQL_09B = read('migrations/09b_confidentialite.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const DENIED = /permission denied/;
let db;

async function createDatabase(names) {
  const base = new PGlite();
  await base.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  for (const name of names) await base.exec(read(`migrations/${name}`));
  await base.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}');
    insert into public.titles (external_id, media_type, title, release_date)
      select 'movie:' || n, 'movie', 'Film ' || n, '2000-01-01' from generate_series(1, 12) n;
    insert into public.watch_entries (user_id, title_id, status, rating) select '${ALICE}', id, 'completed', 9 from public.titles;`);
  return base;
}
const before = await createDatabase(files.filter((name) => name < '09b')); // la vraie base avant le 09b
const model = await createDatabase(files);
beforeEach(async () => {
  db = await model.clone();
});
afterEach(() => db.close());

async function as(user, sql) {
  await db.exec(`select set_config('app.uid', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec(`reset role; select set_config('app.uid', '', false)`);
  }
}
const set = (user, name, value) => as(user, `update public.profiles set ${name} = ${value} where id = '${user}'`);
const follow = () => as(BOB, `insert into public.follows (follower_id, followee_id) values ('${BOB}', '${ALICE}')`);
// Ce que Bob lit chez Alice : [lignes de sa liste, lignes de ses stats]
const seen = async (user = BOB) => [
  (await as(user, `select * from public.watch_entries where user_id = '${ALICE}'`)).length,
  (await as(user, `select * from public.user_stats where user_id = '${ALICE}'`)).length,
];

test('test du test : avant le 09b, Bob lisait tout ; après, plus rien, et huit « OK » deux fois', async () => {
  await db.close();
  db = await before.clone();
  assert.deepEqual(await seen(), [12, 1]);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await db.exec(SQL_09B)).at(-1).rows.map((r) => r.resultat), Array(8).fill('OK'));
    assert.deepEqual([await seen(), await seen(ALICE)], [[0, 0], [12, 1]]);
  }
});

test('privé même pour une personne qui me suit, tant que je n’ai pas activé le partage', async () => {
  await follow();
  assert.deepEqual(await seen(), [0, 0]);
  await set(ALICE, 'share_tracking', true);
  assert.deepEqual(await seen(), [12, 1]);
  await set(ALICE, 'share_tracking', false);
  assert.deepEqual(await seen(), [0, 0]);
});

test('partage activé : rien pour une personne qui ne me suit pas, ni bloquée', async () => {
  await set(ALICE, 'share_tracking', true);
  assert.deepEqual(await seen(), [0, 0]);
  await follow();
  assert.deepEqual(await seen(), [12, 1]);
  await as(ALICE, `insert into public.blocks (blocker_id, blocked_id) values ('${ALICE}', '${BOB}')`);
  assert.deepEqual(await seen(), [0, 0]);
});

test('profil privé : une demande en attente ne donne rien', async () => {
  await set(ALICE, 'share_tracking', true);
  await set(ALICE, 'is_private', true);
  await follow();
  assert.deepEqual(await seen(), [0, 0]);
});

test('personne ne change le réglage ou le badge d’un autre', async () => {
  for (const name of ['share_tracking', 'show_badges']) {
    await as(BOB, `update public.profiles set ${name} = true where id = '${ALICE}'`);
    await as(BOB, `update public.profiles set ${name} = true`); // sans filtre : sa ligne seulement
    const found = (await db.query(`select id, ${name} as v from public.profiles order by id`)).rows;
    assert.deepEqual(found.map((r) => r.v), [false, true]);
  }
});

test('le pseudo reste lisible, et mon suivi marche toujours', async () => {
  assert.equal((await as(BOB, `select username, avatar_url from public.profiles where id = '${ALICE}'`)).length, 1);
  await as(ALICE, `update public.watch_entries set rating = 3 where user_id = '${ALICE}'`);
  assert.equal((await as(ALICE, 'select * from public.watch_entries where rating = 3')).length, 12);
  await as(BOB, `update public.watch_entries set rating = 1`);
  await as(BOB, `delete from public.watch_entries`);
  assert.equal((await as(ALICE, 'select * from public.watch_entries where rating = 3')).length, 12);
  assert.equal((await as(ALICE, 'select public.checkin() as r'))[0].r.xp, 5);
  await assert.rejects(as(null, 'select * from public.watch_entries'), DENIED);
});
