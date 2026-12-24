// Tests des badges à paliers et de la date d'abandon (fichier SQL 09h).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { files, filesBefore } from './migrations.mjs';

const read = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
const SQL_09H = read('09h_paliers.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const PERSON = '99999999-9999-4999-8999-999999999999';
const DENIED = /permission denied/;
const TEN_OK = Array(10).fill('OK');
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
  for (const name of names) await base.exec(read(name));
  await base.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}');
    insert into public.titles (external_id, media_type, title, release_date)
      select 'movie:' || n, 'movie', 'Film ' || n, '2015-01-01' from generate_series(1, 260) n;
    insert into public.titles (external_id, media_type, title, release_date) values
      ('movie:vieux', 'movie', 'Vieux', current_date - interval '30 years 2 days'),
      ('movie:presque', 'movie', 'Presque', current_date - interval '29 years 11 months'),
      ('movie:futur', 'movie', 'Futur', current_date + 30);
    insert into public.titles (external_id, media_type, title) values ('movie:sansdate', 'movie', 'Sans date');
    insert into public.titles (external_id, media_type, title) select 'tv:' || n, 'tv', 'Série ' || n from generate_series(1, 6) n;
    insert into public.episodes (title_id, external_id, season_number, episode_number, name, air_date)
      select t.id, t.external_id || '-' || n, 1, n, 'E', '2001-01-01'
      from public.titles t, generate_series(1, 2) n where t.external_id like 'tv:%';
    insert into public.people (id, external_id, name) values ('${PERSON}', '1', 'Actrice');`);
  return base;
}
const before = await createDatabase(filesBefore('09h')); // la vraie base avant le 09h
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
const rows = async (sql) => (await db.query(sql)).rows;
const list = (ids) => ids.map((id) => `'${id}'`).join();
const films = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `movie:${from + i}`);
const follow = (user, ids, status = 'completed') => as(user, `insert into public.watch_entries (user_id, title_id, status)
  select '${user}', id, '${status}' from public.titles where external_id in (${list(ids)})
  on conflict (user_id, title_id) do update set status = excluded.status`);
const see = (user, id, where = 'true') => as(user, `insert into public.episode_entries (user_id, episode_id)
  select '${user}', e.id from public.episodes e join public.titles t on t.id = e.title_id where t.external_id = '${id}' and ${where}`);
const badge = async (user, id) => (await as(user, 'select * from public.my_badge_tiers()')).find((b) => b.id === id);
// Lu dans la table : prouve que la base donne le palier toute seule.
const tiers = async (user, id) => (await rows(`select tier from public.user_badge_tiers
  where user_id = '${user}' and badge_id = '${id}' order by tier`)).map((r) => r.tier);

test('au départ : dix badges, rien de gagné, seulement le premier objectif', async () => {
  const all = await as(ALICE, 'select * from public.my_badge_tiers()');
  assert.deepEqual(all.map((b) => b.id), ['premier_titre', 'dix_films', 'premiere_serie', 'premiere_note', 'premier_quiz', 'quiz_parfait',
    'serie_sept_jours', 'acteur_favori', 'classique', 'fidele']);
  for (const b of all) assert.deepEqual([b.progress, b.earned], [0, []]);
  assert.deepEqual((({ goal, description }) => [goal, description])(all[1]), [10, 'Regarde 10 films.']);
});

test('films : 10, 50, 100 puis 250 ; seul le prochain palier est montré', async () => {
  await follow(ALICE, films(1, 9));
  assert.deepEqual(await tiers(ALICE, 'dix_films'), []);
  await follow(ALICE, films(10, 49));
  assert.deepEqual(await tiers(ALICE, 'dix_films'), [1]);
  let b = await badge(ALICE, 'dix_films');
  assert.deepEqual([b.progress, b.goal, b.description, b.earned.map((e) => e.goal)], [49, 50, 'Regarde 50 films.', [10]]);
  assert.ok(!JSON.stringify(b).includes('100'));
  await follow(ALICE, films(50, 120)); // deux paliers d'un coup
  assert.deepEqual(await tiers(ALICE, 'dix_films'), [1, 2, 3]);
  await follow(ALICE, films(121, 260));
  b = await badge(ALICE, 'dix_films');
  assert.deepEqual([b.progress, b.goal, b.earned.length], [250, null, 4]);
  assert.deepEqual(await tiers(BOB, 'dix_films'), []);
});

test('un palier gagné reste acquis, avec sa date, et la barre ne descend pas dessous', async () => {
  await follow(ALICE, films(1, 12));
  const { earned } = await badge(ALICE, 'dix_films');
  await as(ALICE, `delete from public.watch_entries where user_id = '${ALICE}'`);
  let b = await badge(ALICE, 'dix_films');
  assert.deepEqual([b.progress, b.goal, b.earned], [10, 50, earned]);
  await db.exec(`update public.badges set is_active = false where id = 'dix_films'`);
  b = await badge(ALICE, 'dix_films');
  assert.deepEqual([b.progress, b.goal, b.earned], [10, null, earned]); // retiré : plus d'objectif, palier gardé
  assert.equal(await badge(BOB, 'dix_films'), undefined);
});

test('actions groupées exclues, aucun XP', async () => {
  const ids = (await rows(`select id from public.titles where external_id in (${list(films(1, 40))})`)).map((r) => r.id);
  await db.exec(`insert into public.person_titles select '${PERSON}', id from public.titles where id in (${list(ids)})`); // rempli par « catalog » (09k)
  const [{ r }] = await as(ALICE, `select public.bulk_track('${PERSON}', array[${list(ids)}]::uuid[], 'completed') as r`);
  assert.equal(r.changed, 40);
  assert.deepEqual(await rows('select * from public.user_badge_tiers'), []);
  const xp = await rows('select user_id, xp, level from public.user_stats order by 1');
  await follow(ALICE, films(41, 50));
  assert.deepEqual(await tiers(ALICE, 'dix_films'), [1]);
  assert.equal((await badge(ALICE, 'dix_films')).progress, 10);
  assert.deepEqual(await rows('select user_id, xp, level from public.user_stats order by 1'), xp);
  assert.deepEqual(await rows('select * from public.xp_events'), []);
});

test('Classique : plus de 30 ans, date connue, film déjà sorti', async () => {
  await follow(ALICE, ['movie:presque', 'movie:futur', 'movie:sansdate']);
  assert.deepEqual(await tiers(ALICE, 'classique'), []);
  await follow(ALICE, ['movie:vieux'], 'watchlist');
  assert.deepEqual(await tiers(ALICE, 'classique'), []);
  await follow(ALICE, ['movie:vieux']);
  assert.deepEqual(await tiers(ALICE, 'classique'), [1]);
});

test('Fidèle : abandonnée, reprise au moins 7 jours après, puis terminée', async () => {
  const age = (days) => db.exec(`update public.watch_entries set dropped_at = now() - interval '${days} days' where user_id = '${ALICE}'`);
  await see(ALICE, 'tv:1', 'episode_number = 1');
  await follow(ALICE, ['tv:1'], 'dropped');
  await follow(ALICE, ['tv:1'], 'watching');
  await see(ALICE, 'tv:1', 'episode_number = 2');
  await follow(ALICE, ['tv:1'], 'completed');
  assert.deepEqual([await tiers(ALICE, 'premiere_serie'), await tiers(ALICE, 'fidele')], [[1], []]); // repris tout de suite
  await age(8);
  assert.equal((await badge(ALICE, 'fidele')).earned.length, 1);
  // Une série jamais abandonnée ne compte pas ; une série abandonnée mais pas terminée non plus.
  await see(BOB, 'tv:2');
  await follow(BOB, ['tv:2'], 'completed');
  await follow(BOB, ['tv:3'], 'dropped');
  await db.exec(`update public.watch_entries set dropped_at = now() - interval '9 days' where user_id = '${BOB}' and dropped_at is not null`);
  await see(BOB, 'tv:3', 'episode_number = 1');
  await follow(BOB, ['tv:3'], 'completed'); // il manque un épisode
  assert.deepEqual([await tiers(BOB, 'premiere_serie'), (await badge(BOB, 'fidele')).progress], [[1], 0]);
});

test('date d’abandon : écrite par la base, gardée ensuite, impossible à choisir', async () => {
  const date = async () => (await rows(`select dropped_at from public.watch_entries where user_id = '${ALICE}'`))[0].dropped_at;
  await follow(ALICE, films(1, 1), 'watching');
  assert.equal(await date(), null);
  await follow(ALICE, films(1, 1), 'dropped');
  const first = await date();
  assert.ok(first);
  await follow(ALICE, films(1, 1), 'completed');
  await db.exec('select pg_sleep(0.01)');
  await follow(ALICE, films(1, 1), 'dropped');
  assert.deepEqual(await date(), first);
  await assert.rejects(as(ALICE, `update public.watch_entries set dropped_at = '2001-01-01'`), DENIED);
  await assert.rejects(as(ALICE, `insert into public.watch_entries (user_id, title_id, dropped_at) select '${ALICE}', id, now() from public.titles limit 1`), DENIED);
});

test('notes, jours d’affilée et acteurs favoris', async () => {
  await follow(ALICE, films(1, 25));
  await as(ALICE, `update public.watch_entries set rating = 7 where user_id = '${ALICE}'`);
  assert.deepEqual(await tiers(ALICE, 'premiere_note'), [1, 2]);
  await db.exec(`update public.user_stats set current_streak = 29, longest_streak = 29, last_active_date = (now() at time zone 'utc')::date - 1 where user_id = '${ALICE}'`);
  await as(ALICE, 'select public.checkin()');
  assert.deepEqual(await tiers(ALICE, 'serie_sept_jours'), [1, 2]);
  await as(ALICE, `insert into public.favorite_people (user_id, person_id) values ('${ALICE}', '${PERSON}')`);
  assert.deepEqual(await tiers(ALICE, 'acteur_favori'), [1]);
});

test('quiz sans faute : 10 sur 10 compte, 9 sur 10 et 5 sur 5 non', async () => {
  let day = 0;
  const play = async (total, good) => {
    day++;
    await db.exec(`with c as (insert into public.arena_challenges (day, scope, format) values (current_date - ${day}, 'commun', 'quiz') returning id),
      r as (insert into public.arena_rounds (challenge_id, position) select c.id, n from c, generate_series(1, ${total}) n returning id, position),
      a as (insert into public.arena_attempts (challenge_id, user_id, mode, correct_count, finished_at) select id, '${ALICE}', 'classe', ${good}, now() from c returning id)
      insert into public.arena_answers (attempt_id, position, round_id, item_order) select a.id, r.position, r.id, '{1,2,3,4}' from a, r`);
  };
  await play(10, 9);
  await play(5, 5);
  let b = await badge(ALICE, 'quiz_parfait');
  assert.deepEqual([b.progress, b.earned], [0, []]);
  await play(10, 10);
  b = await badge(ALICE, 'quiz_parfait');
  assert.deepEqual([b.progress, b.goal, b.earned.length], [1, 5, 1]);
  assert.equal((await badge(ALICE, 'premier_quiz')).progress, 3);
});

test('Explorateur : prêt mais caché ; un genre compte à partir de 2 films', async () => {
  await db.exec(`update public.titles set genre_ids = '{18,35,28,53,80}' where external_id in ('movie:1', 'movie:2');
    update public.titles set genre_ids = '{27}' where external_id = 'movie:3'`);
  await follow(ALICE, films(1, 4));
  assert.equal(await badge(ALICE, 'explorateur'), undefined);
  await db.exec(`update public.badges set is_active = true where id = 'explorateur'`);
  const b = await badge(ALICE, 'explorateur');
  assert.deepEqual([b.progress, b.goal, b.earned.length], [5, 10, 1]);
});

test('sécurité : l’app ne peut rien écrire ni appeler, et ne lit pas les badges des autres', async () => {
  await follow(ALICE, films(1, 1));
  for (const user of [ALICE, null]) {
    for (const sql of [
      `insert into public.user_badge_tiers (user_id, badge_id, tier) values ('${ALICE}', 'dix_films', 1)`,
      'update public.user_badge_tiers set tier = 4', 'delete from public.user_badge_tiers', 'select * from public.badge_tiers',
      'update public.badge_tiers set goal = 1', `update public.badges set rule = 'films_vus'`, 'select * from public.user_badges',
      `select public.award_badge_tiers('${ALICE}')`, `select * from public.badge_counts('${BOB}')`,
    ]) await assert.rejects(as(user, sql), DENIED, sql);
  }
  await assert.rejects(as(null, 'select * from public.my_badge_tiers()'), DENIED);
  const seenByBob = async () => (await as(BOB, `select * from public.user_badge_tiers where user_id = '${ALICE}'`)).length;
  assert.equal(await seenByBob(), 0);
  await as(ALICE, `update public.profiles set show_badges = true where id = '${ALICE}'`);
  assert.equal(await seenByBob(), 1);
  await as(ALICE, `insert into public.blocks (blocker_id, blocked_id) values ('${ALICE}', '${BOB}')`);
  assert.equal(await seenByBob(), 0);
  // Une règle inventée est refusée par la base, même au propriétaire.
  await assert.rejects(db.exec(`update public.badges set rule = 'delete from titles' where id = 'dix_films'`), /badges_rule_check/);
});

test('limite de 20 appels par minute, puis liste vide ; les paliers se gagnent quand même', async () => {
  const count = async () => (await as(ALICE, 'select * from public.my_badge_tiers()')).length;
  for (let i = 1; i <= 20; i++) assert.equal(await count(), 10);
  assert.equal(await count(), 0);
  await follow(ALICE, films(1, 10));
  assert.deepEqual(await tiers(ALICE, 'dix_films'), [1]);
});

test('un problème de badge n’empêche pas de suivre un film', async () => {
  await db.exec('alter table public.user_badge_tiers rename to en_panne');
  await follow(ALICE, films(1, 1));
  assert.equal((await rows('select * from public.watch_entries')).length, 1);
});

test('sur une base déjà utilisée : badges et dates gardés, dix « OK », deux lancements, ordre de la liste inchangé', async () => {
  await db.close();
  db = await before.clone();
  await follow(ALICE, films(1, 60));
  await follow(ALICE, films(61, 61), 'dropped');
  await db.exec(`update public.user_badges set earned_at = '2026-12-01'`);
  // Un sans-faute gagné avec l'ancienne règle, sans partie retrouvée : gardé aussi.
  await db.exec(`insert into public.user_badges (user_id, badge_id, earned_at) values ('${BOB}', 'quiz_parfait', '2026-12-02')`);
  const photo = () => rows('select id, status, updated_at from public.watch_entries order by id');
  const old = await photo();
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await db.exec(SQL_09H)).at(-1).rows.map((r) => r.resultat), TEN_OK);
    assert.deepEqual(await photo(), old);
  }
  const earned = await rows(`select tier, earned_at = '2026-12-01' as kept from public.user_badge_tiers where user_id = '${ALICE}' and badge_id = 'dix_films' order by 1`);
  assert.deepEqual(earned, [{ tier: 1, kept: true }, { tier: 2, kept: false }]);
  assert.deepEqual(await tiers(BOB, 'quiz_parfait'), [1]);
  assert.deepEqual(await rows(`select dropped_at = updated_at as same from public.watch_entries where status = 'dropped'`), [{ same: true }]);
});

test('lancé trop tôt : refus propre. 09c, 09d et 09e relancés après : refusés, rien ne change', async () => {
  await follow(ALICE, films(1, 10));
  const photo = async () => JSON.stringify([await rows('select * from public.badges order by id'), await rows('select * from public.user_badge_tiers order by 2, 3')]);
  const old = await photo();
  for (const name of ['09c_acteurs.sql', '09d_badges.sql', '09e_limite_badges.sql']) {
    await assert.rejects(db.exec(read(name)), undefined, name);
    await db.exec('rollback');
    assert.equal(await photo(), old);
    assert.equal((await rows(`select to_regprocedure('public.my_badges()') as f`))[0].f, null);
  }
  await follow(ALICE, films(11, 50)); // tout marche encore
  assert.deepEqual(await tiers(ALICE, 'dix_films'), [1, 2]);

  await db.close();
  db = await createDatabase(filesBefore('09h').filter((name) => !name.startsWith('09g')));
  await assert.rejects(db.exec(SQL_09H), /Lance d'abord les fichiers 09c et 09g/);
  await db.exec('rollback');
  assert.equal((await rows(`select to_regclass('public.badge_tiers') as t`))[0].t, null);
});
