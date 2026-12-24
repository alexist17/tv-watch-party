// Tests des limites du catalogue et des genres (fichier SQL 09g).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { filesBefore } from './migrations.mjs';

const read = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
const SQL_09G = read('09g_limite_catalogue.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const DENIED = /permission denied/;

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
  for (const name of names) await base.exec(read(name));
  await base.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}')`);
  return base;
}
const model = await createDatabase([...filesBefore('09g'), '09g_limite_catalogue.sql']);
let db;
beforeEach(async () => {
  db = await model.clone();
  await db.exec(`update public.catalog_limits set maximum = 20000 where kind = 'total'`);
});
afterEach(() => db.close());

const allow = async (user, kind = 'browse', cost = 1, calls = cost) =>
  (await db.query('select public.catalog_allow($1, $2, $3, $4) as r', [user, kind, cost, calls])).rows[0].r;
const rows = async (sql) => (await db.query(sql)).rows;
// Fait comme si le temps passait : les compteurs datent d'avant.
const wait = (duration) => db.exec(`update public.catalog_usage set started_at = started_at - interval '${duration}';
  update public.catalog_usage_total set started_at = started_at - interval '${duration}'`);
// Un test ne doit pas tomber sur un changement de minute ou d'heure.
async function calm() {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 5000) await new Promise((done) => setTimeout(done, left + 50));
}

test('par personne : 60 rangées par minute, puis refus ; l’autre personne et la recherche ne sont pas gênées', async () => {
  await calm();
  for (let i = 1; i <= 60; i++) assert.equal(await allow(ALICE), 'ok');
  assert.equal(await allow(ALICE), 'user');
  assert.equal(await allow(BOB), 'ok');
  assert.equal(await allow(ALICE, 'search'), 'ok');
  assert.equal((await rows(`select used from public.catalog_usage where user_id = '${ALICE}' and kind = 'browse' and period = 'minute'`))[0].used, 60);
  await wait('1 minute');
  assert.equal(await allow(ALICE), 'ok');
});

test('une recherche filtrée compte pour 3', async () => {
  await calm();
  for (let i = 1; i <= 9; i++) assert.equal(await allow(ALICE, 'search', 3), 'ok');
  assert.equal(await allow(ALICE, 'search', 2), 'ok'); // 29 sur 30
  assert.equal(await allow(ALICE, 'search', 3), 'user');
  assert.equal(await allow(ALICE, 'search', 1), 'ok');
});

test('la limite par heure tient quand la minute recommence', async () => {
  await calm();
  await db.exec(`update public.catalog_limits set maximum = 5 where kind = 'browse' and period = 'hour'`);
  for (let i = 1; i <= 5; i++) assert.equal(await allow(ALICE), 'ok');
  await db.exec(`update public.catalog_usage set started_at = started_at - interval '1 minute' where period = 'minute'`);
  assert.equal(await allow(ALICE), 'user');
  await wait('1 hour');
  assert.equal(await allow(ALICE), 'ok');
});

test('plafond de toute l’app : refus « app », sans rien compter à la personne', async () => {
  await calm();
  await db.exec(`update public.catalog_limits set maximum = 10 where kind = 'total' and period = 'hour'`);
  assert.equal(await allow(ALICE, 'browse', 1, 7), 'ok');
  assert.equal(await allow(BOB, 'browse', 1, 4), 'app');
  assert.deepEqual(await rows(`select * from public.catalog_usage where user_id = '${BOB}'`), []);
  assert.equal(await allow(BOB, 'browse', 1, 3), 'ok');
  assert.equal(await allow(BOB, 'browse', 1, 0), 'ok'); // sans appel à TMDB
  await wait('1 hour');
  assert.equal(await allow(BOB, 'browse', 1, 4), 'ok');
});

test('plafond réel par seconde : jamais plus de 30 appels à TMDB', async () => {
  await db.exec(`update public.catalog_limits set maximum = 30 where kind = 'total' and period = 'second'`);
  let refused = 0;
  for (let i = 0; i < 12; i++) if (await allow(ALICE, 'browse', 1, 20) === 'app') refused++;
  assert.ok(refused >= 1);
  assert.ok((await rows(`select used from public.catalog_usage_total where period = 'second'`))[0].used <= 30);
});

test('demandes incorrectes : erreur, donc refus par "catalog"', async () => {
  for (const args of [[null], [ALICE, 'total'], [ALICE, 'x'], [ALICE, null], [ALICE, 'browse', 0], [ALICE, 'browse', -5], [ALICE, 'browse', 21],
    [ALICE, 'browse', 1, -1], [ALICE, 'browse', 1, 21], [ALICE, 'browse', null], ['33333333-3333-3333-3333-333333333333']]) {
    await assert.rejects(allow(...args), undefined, JSON.stringify(args));
  }
  await db.exec(`delete from public.catalog_limits where kind = 'total'`);
  await assert.rejects(allow(ALICE)); // un réglage effacé ne supprime pas la limite
});

test('l’app ne peut rien lire, rien changer, rien appeler ; le serveur appelle seulement le contrôle', async () => {
  await allow(ALICE);
  const attempts = ['select * from public.catalog_limits', 'update public.catalog_limits set maximum = 99999', 'select * from public.catalog_usage',
    'delete from public.catalog_usage', 'select * from public.catalog_usage_total'];
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await db.exec(`set role ${role}`);
    for (const sql of attempts) await assert.rejects(db.exec(sql), DENIED, `${role} : ${sql}`);
    if (role === 'service_role') assert.equal(await allow(ALICE), 'ok');
    else await assert.rejects(allow(ALICE), DENIED);
    await db.exec('reset role');
  }
  await db.exec(`delete from auth.users where id = '${ALICE}'`); // compte supprimé : compteurs supprimés
  assert.deepEqual(await rows('select * from public.catalog_usage'), []);
});

test('cache : le ménage efface après 30 jours, garde le reste', async () => {
  await db.exec(`set role service_role;
    insert into public.catalog_cache (key, payload, updated_at) values ('vieux', '{}', now() - interval '31 days'), ('home:1', '{}', now() - interval '29 days');
    insert into public.catalog_cache (key, payload) values ('neuf', '{}') on conflict (key) do update set payload = excluded.payload;
    reset role`);
  assert.deepEqual((await rows('select key from public.catalog_cache order by key')).map((r) => r.key), ['home:1', 'neuf']);
});

test('genres : le serveur les écrit, l’app les lit seulement', async () => {
  await db.exec(`set role service_role; insert into public.titles (external_id, media_type, title, genre_ids) values ('movie:1', 'movie', 'F', '{18,10751}'); reset role`);
  await db.exec('set role authenticated');
  assert.deepEqual(await rows('select genre_ids from public.titles'), [{ genre_ids: [18, 10751] }]);
  await assert.rejects(db.exec(`update public.titles set genre_ids = '{1}'`), DENIED);
  await db.exec('reset role');
});

test('sept « OK » deux fois, tes réglages gardés, refus propre avant le 09f', async () => {
  await db.exec(`update public.catalog_limits set maximum = 77 where kind = 'search' and period = 'minute'`);
  for (let i = 0; i < 2; i++) assert.deepEqual((await db.exec(SQL_09G)).at(-1).rows.map((r) => r.resultat), Array(7).fill('OK'));
  assert.equal((await rows(`select maximum from public.catalog_limits where kind = 'search' and period = 'minute'`))[0].maximum, 77);
  await db.close();
  db = await createDatabase(filesBefore('09f'));
  await assert.rejects(db.exec(SQL_09G), /Lance d'abord le fichier 09f/);
  await db.exec('rollback');
  assert.equal((await rows(`select to_regclass('public.catalog_limits') as t`))[0].t, null);
});
