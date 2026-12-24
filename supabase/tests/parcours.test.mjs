// Tests des Parcours et du contrôle des filmographies (09k).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { filesBefore } from './migrations.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const SQL_09K = read('migrations/09k_parcours.sql');
const MARVEL = read('content/parcours_marvel_01.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const DENIED = /permission denied/;

const model = new PGlite();
await model.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
for (const name of filesBefore('09k')) await model.exec(read(`migrations/${name}`));
const first = await model.exec(SQL_09K);
// Films 1 à 60 sortis, 61 pas encore. L'acteur 1 joue dans 1 à 4 et 61, l'acteur 2 dans rien de connu.
await model.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}');
  insert into public.titles (provider, external_id, media_type, title, release_date)
    select 'tmdb', 'movie:' || n, 'movie', 'Film ' || n, case when n = 61 then current_date + 9 else date '2020-01-01' + n end from generate_series(1, 61) n;
  insert into public.people (external_id, name) values ('1', 'Actrice'), ('2', 'Inconnu');
  insert into public.person_titles select p.id, t.id from public.people p, public.titles t
    where p.external_id = '1' and t.external_id in ('movie:1', 'movie:2', 'movie:3', 'movie:4', 'movie:61');
  insert into public.journeys (id, name) values ('essai', 'Essai'), ('vide', 'Rien de validé');
  insert into public.journey_titles (journey_id, position, external_id, label, source_url, status) values
    ('essai', 2, 'movie:1', 'Un', 'https://exemple.test', 'validée'), ('essai', 1, 'movie:2', 'Deux', 'https://exemple.test', 'validée'),
    ('essai', 3, 'movie:3', 'Trois', 'https://exemple.test', 'brouillon'), ('essai', 4, 'movie:4', 'Quatre', 'https://exemple.test', 'retirée'),
    ('essai', 5, 'movie:999', 'Pas chargé', 'https://exemple.test', 'validée'), ('vide', 1, 'movie:1', 'Un', 'https://exemple.test', 'brouillon')`);
let db;
beforeEach(async () => {
  db = await model.clone();
});
afterEach(() => db.close());

const rows = async (sql) => (await db.query(sql)).rows;
async function as(user, sql, role = 'authenticated') {
  await db.exec(`select set_config('app.uid', '${user ?? ''}', false); set role ${role}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec(`reset role; select set_config('app.uid', '', false)`);
  }
}
const call = async (user, sql) => (await as(user, `select public.${sql} as r`))[0].r;
const ids = async (...numbers) => `'{${(await rows(`select id from public.titles where external_id = any ('{${numbers.map((n) => `movie:${n}`)}}')`)).map((row) => row.id)}}'`;
const person = async (n) => (await rows(`select id from public.people where external_id = '${n}'`))[0].id;
const list = async (user) => (await rows(`select t.external_id, w.status from public.watch_entries w join public.titles t on t.id = w.title_id
  where w.user_id = '${user}' order by 1`)).map((row) => `${row.external_id} ${row.status}`);

test('tous les contrôles affichent OK, même relancés', async () => {
  for (const result of [first, await db.exec(SQL_09K)]) {
    assert.equal(result.at(-1).rows.length, 6);
    assert.deepEqual(result.at(-1).rows.filter((row) => row.resultat !== 'OK'), []);
  }
});

test('l’app ne lit ni n’écrit les tables, et le serveur ne valide rien', async () => {
  for (const name of ['person_titles', 'journeys', 'journey_titles']) {
    for (const sql of [`select * from public.${name}`, `delete from public.${name}`]) await assert.rejects(as(ALICE, sql), DENIED, sql);
  }
  await assert.rejects(as(null, `update public.journey_titles set status = 'validée'`, 'service_role'), DENIED);
  await assert.rejects(as(ALICE, `select public.bulk_apply('${BOB}', null, 'essai', '{}', '{}', 'watchlist')`), DENIED);
  await assert.rejects(as(null, 'select public.my_journeys()', 'anon'), DENIED);
  assert.equal((await call(null, 'my_journeys()')).status, 'not_authenticated');
});

test('acteur : seuls les titres de sa filmographie sont acceptés', async () => {
  const one = await person(1);
  assert.deepEqual(await call(ALICE, `bulk_track('${one}', ${await ids(1, 2, 50)}, 'watchlist')`), { status: 'ok', changed: 2 });
  assert.deepEqual(await list(ALICE), ['movie:1 watchlist', 'movie:2 watchlist']);
  assert.deepEqual(await call(ALICE, `bulk_track('${one}', ${await ids(1, 3, 61)}, 'completed')`), { status: 'ok', changed: 2 }); // 61 pas sorti
  assert.equal((await call(ALICE, `bulk_track('${one}', ${await ids(50)}, 'watchlist')`)).status, 'invalid');
  assert.equal((await call(ALICE, `bulk_track('${await person(2)}', ${await ids(1)}, 'watchlist')`)).status, 'invalid');
  assert.equal((await call(ALICE, `bulk_track(null, ${await ids(1)}, 'watchlist')`)).status, 'invalid');
  assert.equal((await call(ALICE, `bulk_track('${one}', ${await ids(...Array.from({ length: 51 }, (_, i) => i + 1))}, 'watchlist')`)).status, 'invalid');
  assert.equal((await call(ALICE, `bulk_track('${one}', ${await ids(1)}, 'dropped')`)).status, 'invalid');
});

test('Parcours : seulement les films validés, dans l’ordre', async () => {
  await as(ALICE, `insert into public.watch_entries (user_id, title_id, status) select '${ALICE}', id, 'completed' from public.titles where external_id = 'movie:2'`);
  assert.deepEqual((await call(ALICE, 'my_journeys()')).journeys, [{ id: 'essai', name: 'Essai', seen: 1, total: 3 }]);
  assert.equal((await call(BOB, 'my_journeys()')).journeys[0].seen, 0);
  const detail = await call(ALICE, `journey_detail('essai')`);
  assert.equal(detail.missing, 1);
  assert.deepEqual(detail.titles.map((title) => [title.title, title.my_status]), [['Film 2', 'completed'], ['Film 1', null]]);
  for (const id of ['vide', 'rien']) assert.deepEqual(await call(ALICE, `journey_detail('${id}')`), { status: 'not_available' });
});

test('cocher un Parcours : ni brouillon, ni XP, ni badge, 5 actions par heure en tout', async () => {
  const stats = () => rows('select user_id, xp, level from public.user_stats order by 1');
  const before = [await stats(), await rows('select * from public.xp_events')];
  assert.deepEqual(await call(ALICE, `journey_track('essai', ${await ids(1, 2, 3, 4)}, 'completed')`), { status: 'ok', changed: 2 });
  assert.deepEqual(await list(ALICE), ['movie:1 completed', 'movie:2 completed']);
  assert.deepEqual([await stats(), await rows('select * from public.xp_events')], before);
  assert.deepEqual(await rows('select * from public.user_badge_tiers'), []);
  assert.deepEqual(await rows('select person_id, journey_id, title_count from public.bulk_actions'), [{ person_id: null, journey_id: 'essai', title_count: 2 }]);
  assert.equal((await call(ALICE, `journey_track('vide', ${await ids(1)}, 'completed')`)).status, 'invalid');
  for (let i = 0; i < 4; i++) assert.equal((await call(ALICE, `journey_track('essai', ${await ids(1)}, 'watchlist')`)).status, 'ok');
  assert.equal((await call(ALICE, `bulk_track('${await person(1)}', ${await ids(1)}, 'watchlist')`)).status, 'too_fast');
});

test('« Pour toi » peut lire et trier par bulk_status, sans pouvoir l’écrire', async () => {
  await as(ALICE, 'select title_id from public.watch_entries order by bulk_status nulls first, updated_at desc');
  await as(ALICE, 'select updated_at from public.episode_entries');
  await assert.rejects(as(ALICE, `update public.watch_entries set bulk_status = 'completed'`), DENIED);
});

test('fichier Marvel : 39 brouillons, invisibles, et relancer garde tes choix', async () => {
  await db.exec(MARVEL);
  const count = () => rows(`select status, count(*)::int as n from public.journey_titles where journey_id = 'marvel' group by 1 order by 1`);
  assert.deepEqual(await count(), [{ status: 'brouillon', n: 39 }]);
  assert.equal((await call(ALICE, 'my_journeys()')).journeys.length, 1);
  await db.exec(`update public.journey_titles set status = 'validée' where external_id = 'movie:1726'`);
  await db.exec(MARVEL);
  assert.deepEqual(await count(), [{ status: 'brouillon', n: 38 }, { status: 'validée', n: 1 }]);
});
