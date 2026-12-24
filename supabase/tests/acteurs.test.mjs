// Tests de la fiche acteur, des favoris et des actions groupées (fichier SQL 09c).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { filesBefore } from './migrations.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const SQL_09C = read('migrations/09c_acteurs.sql');
const SQL_09D = read('migrations/09d_badges.sql');
const SQL_09E = read('migrations/09e_limite_badges.sql');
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
    insert into public.titles (external_id, media_type, title, release_date) select 'movie:1' || n, 'movie', 'Autre ' || n, '2001-01-01' from generate_series(100, 160) n;
    insert into public.titles (external_id, media_type, title) values ('tv:1', 'tv', 'Série'), ('movie:98', 'movie', 'Sans date');
    insert into public.titles (external_id, media_type, title, release_date) values ('movie:99', 'movie', 'Futur', current_date + 30);`);
  return base;
}
const PERSON = '99999999-9999-4999-8999-999999999999';
const before = await createDatabase(filesBefore('09c')); // la vraie base avant le 09c
const model = await createDatabase(filesBefore('09h'));
await model.exec(`insert into public.people (id, external_id, name) values ('${PERSON}', '1', 'Actrice')`);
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
const rows = async (sql) => (await db.query(sql)).rows;
const ids = async (where) => (await rows(`select id from public.titles where ${where} order by external_id`)).map((r) => r.id);
const bulk = async (user, titles, status, person = PERSON) =>
  (await as(user, `select public.bulk_track(${person ? `'${person}'` : 'null'}, array[${titles.map((t) => `'${t}'`)}]::uuid[], ${status ? `'${status}'` : 'null'}) as r`))[0].r;
const list = () => rows(`select t.external_id as id, w.status, w.bulk_status, w.rating, w.completed_at from public.watch_entries w
  join public.titles t on t.id = w.title_id where w.user_id = '${ALICE}' order by 1`);
const badges = async (user) => (await rows(`select badge_id from public.user_badges where user_id = '${user}' order by 1`)).map((r) => r.badge_id);

test('tout ajouter : films et séries, sans toucher à ma liste, un seul résumé', async () => {
  const mine = await ids("external_id in ('movie:1', 'movie:2')");
  await as(ALICE, `insert into public.watch_entries (user_id, title_id, status, rating) values
    ('${ALICE}', '${mine[0]}', 'completed', 9), ('${ALICE}', '${mine[1]}', 'dropped', null)`);
  const all = await ids("external_id in ('movie:1', 'movie:2', 'movie:3', 'movie:99', 'tv:1')");
  assert.deepEqual(await bulk(ALICE, all, 'watchlist'), { status: 'ok', changed: 3 });
  assert.deepEqual((await list()).map((r) => [r.id, r.status, r.bulk_status, r.rating]), [
    ['movie:1', 'completed', null, 9], ['movie:2', 'dropped', null, null], ['movie:3', 'watchlist', 'watchlist', null],
    ['movie:99', 'watchlist', 'watchlist', null], ['tv:1', 'watchlist', 'watchlist', null]]);
  assert.deepEqual(await rows('select status, title_count from public.bulk_actions'), [{ status: 'watchlist', title_count: 3 }]);
  assert.deepEqual(await bulk(ALICE, all, 'watchlist'), { status: 'ok', changed: 0 }); // rien de neuf : pas de résumé
  assert.equal((await rows('select * from public.bulk_actions')).length, 1);
});

test('marquer comme vus : films sortis seulement, sans date, et seulement depuis « à voir »', async () => {
  const [seen, dropped, waiting] = await ids("external_id in ('movie:1', 'movie:2', 'movie:3')");
  await as(ALICE, `insert into public.watch_entries (user_id, title_id, status, rating, completed_at) values
    ('${ALICE}', '${seen}', 'completed', 9, '2020-02-02'), ('${ALICE}', '${dropped}', 'dropped', null, null), ('${ALICE}', '${waiting}', 'watchlist', null, null)`);
  const all = await ids("external_id in ('movie:1', 'movie:2', 'movie:3', 'movie:4', 'movie:98', 'movie:99', 'tv:1')");
  assert.deepEqual(await bulk(ALICE, all, 'completed'), { status: 'ok', changed: 2 });
  const found = await list();
  assert.deepEqual(found.map((r) => [r.id, r.status, r.bulk_status, r.rating]), [['movie:1', 'completed', null, 9],
    ['movie:2', 'dropped', null, null], ['movie:3', 'completed', 'completed', null], ['movie:4', 'completed', 'completed', null]]);
  assert.equal(found[0].completed_at.toISOString().slice(0, 10), '2020-02-02');
  assert.deepEqual([found[2].completed_at, found[3].completed_at], [null, null]);
});

test('ni badge ni XP, même avec 50 films ; un film marqué ensuite à la main compte', async () => {
  const fifty = (await ids("title like 'Autre%'")).slice(0, 50);
  assert.equal((await bulk(ALICE, fifty, 'completed')).changed, 50);
  assert.equal((await bulk(ALICE, await ids("external_id = 'movie:5'"), 'watchlist')).changed, 1);
  assert.deepEqual([await badges(ALICE), await rows('select * from public.xp_events')], [[], []]);
  await as(ALICE, `update public.watch_entries set status = 'completed' where user_id = '${ALICE}' and status = 'watchlist'`);
  assert.deepEqual(await badges(ALICE), ['premier_titre']);
});

test('limites : 50 titres par action, 5 actions par heure, par personne', async () => {
  const many = await ids("title like 'Autre%'");
  // La table des traces accepte le type « groupe » : aucune liste fermée sur "kind".
  assert.deepEqual(await rows("select conname from pg_constraint where conrelid = 'public.rate_events'::regclass and contype = 'c'"), []);
  assert.deepEqual(await bulk(ALICE, many.slice(0, 51), 'watchlist'), { status: 'invalid' });
  for (let i = 0; i < 5; i++) assert.equal((await bulk(ALICE, [many[i]], 'watchlist')).status, 'ok');
  for (let i = 0; i < 3; i++) assert.deepEqual(await bulk(ALICE, [many[9]], 'watchlist'), { status: 'too_fast' });
  assert.equal((await list()).length, 5);
  assert.deepEqual(await rows("select count(*)::int as n from public.rate_events where kind = 'groupe'"), [{ n: 5 }]);
  assert.equal((await bulk(BOB, [many[0]], 'watchlist')).status, 'ok');
  await db.exec("update public.rate_events set created_at = created_at - interval '61 minutes'");
  assert.equal((await bulk(ALICE, [many[9]], 'watchlist')).status, 'ok');
});

test('demandes incorrectes : refusées sans rien écrire', async () => {
  const [one] = await ids("external_id = 'movie:1'");
  for (const args of [[[], 'watchlist'], [[one], 'dropped'], [[one], null], [[one], 'watchlist', BOB], [[one], 'watchlist', null]]) {
    assert.deepEqual(await bulk(ALICE, ...args), { status: 'invalid' });
  }
  assert.deepEqual([await list(), await rows('select * from public.bulk_actions')], [[], []]);
  await assert.rejects(bulk(null, [one], 'watchlist'), DENIED);
});

test('favoris : badge « Fan », et lisibles par moi seulement, même avec le partage activé', async () => {
  const add = (user, owner) => as(user, `insert into public.favorite_people (user_id, person_id) values ('${owner}', '${PERSON}')`);
  await add(ALICE, ALICE);
  assert.deepEqual(await badges(ALICE), ['acteur_favori']);
  await assert.rejects(add(BOB, ALICE), /row-level security|duplicate/);
  await as(ALICE, `update public.profiles set share_tracking = true, show_badges = true where id = '${ALICE}'`);
  await as(BOB, `insert into public.follows (follower_id, followee_id) values ('${BOB}', '${ALICE}')`);
  await bulk(ALICE, await ids("external_id = 'movie:1'"), 'watchlist');
  for (const table of ['favorite_people', 'bulk_actions']) {
    assert.deepEqual([(await as(ALICE, `select * from public.${table}`)).length, (await as(BOB, `select * from public.${table}`)).length], [1, 0]);
  }
  await as(BOB, 'delete from public.favorite_people');
  assert.equal((await rows('select * from public.favorite_people')).length, 1);
  await as(ALICE, 'delete from public.favorite_people');
  assert.equal((await rows('select * from public.favorite_people')).length, 0);
  assert.deepEqual(await badges(ALICE), ['acteur_favori']); // reste acquis
});

test('l’app ne peut écrire ni les acteurs, ni les résumés', async () => {
  for (const user of [ALICE, null]) {
    for (const sql of [
      "insert into public.people (external_id, name) values ('2', 'X')", "update public.people set name = 'X'", 'delete from public.people',
      `insert into public.bulk_actions (user_id, person_id, status, title_count) values ('${ALICE}', '${PERSON}', 'watchlist', 1)`,
      'delete from public.bulk_actions', "update public.favorite_people set created_at = now()",
    ]) await assert.rejects(as(user, sql), DENIED, sql);
  }
  assert.equal((await as(ALICE, 'select * from public.people')).length, 1);
  await assert.rejects(as(null, 'select * from public.people'), DENIED);
});

test('sur la vraie base : huit « OK » deux fois ; relançable après 09d et 09e ; refus propre avant le 09d', async () => {
  const results = async (sql) => (await db.exec(sql)).at(-1).rows.map((r) => r.resultat);
  await db.close();
  db = await before.clone();
  for (let i = 0; i < 2; i++) assert.deepEqual(await results(SQL_09C), Array(8).fill('OK'));
  await as(ALICE, `insert into public.watch_entries (user_id, title_id) select '${ALICE}', id from public.titles where external_id = 'movie:1'`);
  await db.exec(SQL_09D);
  await db.exec(SQL_09E);
  assert.deepEqual(await results(SQL_09C), Array(8).fill('OK'));
  assert.deepEqual(await badges(ALICE), ['premier_titre']);
  assert.equal((await as(ALICE, 'select * from public.my_badges()')).length, 8);

  await db.close();
  db = await createDatabase(filesBefore('09d'));
  await assert.rejects(db.exec(SQL_09C), /Lance d'abord les fichiers 09d et 09e/);
});
