// Tests des badges (fichiers SQL 09d et 09e).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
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
    insert into public.titles (external_id, media_type, title) values ('tv:1', 'tv', 'Série');
    insert into public.titles (external_id, media_type, title, release_date) values ('movie:99', 'movie', 'Futur', current_date + 30);
    insert into public.episodes (title_id, external_id, season_number, episode_number, name, air_date)
      select t.id, s || '-' || n, s, n, 'E', case when n = 4 then current_date + 30 else '2001-01-01' end
      from public.titles t, generate_series(0, 1) s, generate_series(1, 4) n where t.external_id = 'tv:1';`);
  return base;
}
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
// Lu dans la table, sans passer par my_badges : prouve que la base donne le badge toute seule.
const earned = async (user) =>
  (await rows(`select badge_id from public.user_badges where user_id = '${user}' order by 1`)).map((r) => r.badge_id);
const progress = async (user, id) => (await as(user, 'select * from public.my_badges()')).find((b) => b.id === id)?.progress;
const follow = (user, ids, status) => as(user, `insert into public.watch_entries (user_id, title_id, status)
  select '${user}', id, '${status}' from public.titles where external_id in (${ids.map((id) => `'${id}'`)})`);
const films = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `movie:${from + i}`);
const seeEpisodes = (user, where) => as(user, `insert into public.episode_entries (user_id, episode_id)
  select '${user}', id from public.episodes where ${where}`);
// Ce que fera le serveur dans le 09c.
const bulk = async (user, ids, status) => {
  await db.exec(`select set_config('app.uid', '${user}', false);
    insert into public.watch_entries (user_id, title_id, status, bulk_status)
      select '${user}', id, '${status}', '${status}' from public.titles where external_id in (${ids.map((id) => `'${id}'`)});
    select set_config('app.uid', '', false)`);
};
async function playQuiz(user, total, good) {
  await db.exec(`update public.arena_formats set daily_rounds = ${total} where id = 'quiz';
    insert into public.quiz_questions (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
      select 'Question de test ' || n || ' ?', 'JUSTE ' || n, 'faux A' || n, 'faux B' || n, 'faux C' || n, 'EXPLICATION ' || n, 'https://exemple.test/' || n
      from generate_series(1, ${total}) n;
    update public.quiz_questions set status = 'validée';`);
  const id = (await rows(`select public.arena_ensure_daily((now() at time zone 'utc')::date) as id`))[0].id;
  for (let i = 1; i <= total; i++) {
    const r = (await as(user, `select public.next_round('${id}') as r`))[0].r;
    const choice = r.view.choices.findIndex((text) => text.startsWith(i <= good ? 'JUSTE' : 'faux'));
    if (i === total) assert.ok(!(await earned(user)).includes('premier_quiz')); // pas avant la fin
    await as(user, `select public.answer_round('${id}', ${i}, '{"choice":${choice}}')`);
  }
}

describe('Gagner un badge', () => {
  test('au départ : sept badges visibles, aucun gagné, rien à moitié rempli', async () => {
    const list = await as(ALICE, 'select * from public.my_badges()');
    assert.equal(list.length, 7);
    for (const b of list) assert.deepEqual([b.progress, b.earned_at], [0, null]);
  });

  test('premier titre, puis dix films (pas neuf)', async () => {
    await follow(ALICE, films(1, 9), 'completed');
    assert.deepEqual(await earned(ALICE), ['premier_titre']);
    assert.equal(await progress(ALICE, 'dix_films'), 9);
    await follow(ALICE, ['movie:99'], 'completed'); // pas encore sorti
    assert.equal(await progress(ALICE, 'dix_films'), 9);
    await follow(ALICE, films(10, 10), 'completed');
    assert.deepEqual(await earned(ALICE), ['dix_films', 'premier_titre']);
    assert.deepEqual(await earned(BOB), []);
  });

  test('première note, sur un film ou un épisode, et avec une modification', async () => {
    await follow(ALICE, films(1, 1), 'completed');
    assert.ok(!(await earned(ALICE)).includes('premiere_note'));
    await as(ALICE, `update public.watch_entries set rating = 8 where user_id = '${ALICE}'`);
    assert.ok((await earned(ALICE)).includes('premiere_note'));
    await seeEpisodes(BOB, 'season_number = 1 and episode_number = 1');
    await as(BOB, `update public.episode_entries set rating = 8 where user_id = '${BOB}'`);
    assert.deepEqual(await earned(BOB), ['premier_titre', 'premiere_note']);
  });

  test('série terminée : déclarée ET tous les épisodes diffusés vus, sans les spéciaux', async () => {
    const finish = () => as(ALICE, `update public.watch_entries set status = 'completed' where user_id = '${ALICE}'`);
    await follow(ALICE, ['tv:1'], 'completed'); // déclarée sans rien avoir vu
    await seeEpisodes(ALICE, 'season_number = 1 and episode_number <= 2');
    assert.ok(!(await earned(ALICE)).includes('premiere_serie'));
    await as(ALICE, `update public.watch_entries set status = 'watching' where user_id = '${ALICE}'`);
    await seeEpisodes(ALICE, 'season_number = 1 and episode_number = 3');
    assert.ok(!(await earned(ALICE)).includes('premiere_serie')); // pas déclarée
    await finish();
    assert.ok((await earned(ALICE)).includes('premiere_serie'));
  });

  test('sept jours d’affilée, par la vraie visite du jour', async () => {
    await db.exec(`update public.user_stats set current_streak = 5, longest_streak = 5, last_active_date = (now() at time zone 'utc')::date - 1`);
    await as(ALICE, 'select public.checkin()');
    assert.deepEqual([await earned(ALICE), await progress(ALICE, 'serie_sept_jours')], [[], 6]);
    await db.exec(`update public.user_stats set last_active_date = last_active_date - 1`);
    await as(ALICE, 'select public.checkin()');
    assert.deepEqual(await earned(ALICE), ['serie_sept_jours']);
  });

  test('quiz : 10/10 donne le sans-faute', async () => {
    await playQuiz(ALICE, 10, 10);
    assert.deepEqual(await earned(ALICE), ['premier_quiz', 'quiz_parfait']);
  });
  test('quiz : 9/10 ne le donne pas', async () => {
    await playQuiz(ALICE, 10, 9);
    assert.deepEqual([await earned(ALICE), await progress(ALICE, 'quiz_parfait')], [['premier_quiz'], 9]);
  });
  test('quiz : 10 bonnes sur 12 ne le donne pas', async () => {
    await playQuiz(ALICE, 12, 10);
    assert.deepEqual(await earned(ALICE), ['premier_quiz']);
  });
  test('quiz : un ancien 5/5 ne le donne pas', async () => {
    await playQuiz(ALICE, 5, 5);
    assert.deepEqual([await earned(ALICE), await progress(ALICE, 'quiz_parfait')], [['premier_quiz'], 5]);
  });
});

describe('Règles', () => {
  test('les actions groupées ne comptent pas, un geste à la main ensuite compte', async () => {
    await bulk(ALICE, films(1, 10), 'completed');
    await bulk(ALICE, films(11, 12), 'watchlist');
    assert.deepEqual([await earned(ALICE), await progress(ALICE, 'dix_films')], [[], 0]);
    await as(ALICE, `update public.watch_entries set status = 'completed' where user_id = '${ALICE}'
      and title_id = (select id from public.titles where external_id = 'movie:11')`);
    assert.deepEqual([await earned(ALICE), await progress(ALICE, 'dix_films')], [['premier_titre'], 1]);
  });

  test('un badge gagné reste acquis, même si tout est retiré ou le badge désactivé', async () => {
    await follow(ALICE, films(1, 10), 'completed');
    const [{ earned_at }] = await rows(`select earned_at from public.user_badges where badge_id = 'dix_films'`);
    await as(ALICE, `delete from public.watch_entries where user_id = '${ALICE}'`);
    await db.exec(`update public.badges set is_active = false where id = 'dix_films'`);
    const badge = (await as(ALICE, 'select * from public.my_badges()')).find((b) => b.id === 'dix_films');
    assert.deepEqual([badge.progress, badge.earned_at], [10, earned_at]);
    assert.equal((await as(BOB, 'select * from public.my_badges()')).find((b) => b.id === 'dix_films'), undefined);
  });

  test('aucun badge ne donne d’XP', async () => {
    const xp = () => rows('select user_id, xp, level from public.user_stats order by 1');
    const before = await xp();
    await follow(ALICE, films(1, 10), 'completed');
    assert.equal((await earned(ALICE)).length, 2);
    assert.deepEqual(await xp(), before);
    assert.deepEqual(await rows('select * from public.xp_events'), []);
  });

  test('un problème de badge n’empêche pas de suivre un film, et se rattrape', async () => {
    await db.exec('alter table public.user_badges rename to en_panne');
    await follow(ALICE, films(1, 1), 'watchlist');
    assert.equal((await rows('select * from public.watch_entries')).length, 1);
    await db.exec('alter table public.en_panne rename to user_badges');
    await as(ALICE, 'select * from public.my_badges()');
    assert.deepEqual(await earned(ALICE), ['premier_titre']);
  });

  test('cocher une saison entière ne calcule les badges qu’une fois', async () => {
    await db.exec(`create table public.compteur (n integer);
      create or replace function public.award_badges(p_user uuid) returns void language sql security definer set search_path = ''
        as $$ insert into public.compteur values (1) $$;`);
    await seeEpisodes(ALICE, 'season_number = 1 and episode_number <= 3');
    assert.equal((await rows('select * from public.compteur')).length, 1);
  });
});

describe('Sécurité', () => {
  test('l’app ne peut ni écrire un badge, ni appeler les fonctions internes, ni toucher la marque groupée', async () => {
    await follow(ALICE, films(1, 1), 'watchlist');
    for (const user of [ALICE, null]) {
      for (const sql of [
        `insert into public.user_badges (user_id, badge_id) values ('${ALICE}', 'dix_films')`,
        `update public.user_badges set earned_at = now()`,
        `delete from public.user_badges`,
        `select * from public.badges`,
        `update public.badges set goal = 1`,
        `select public.award_badges('${ALICE}')`,
        `select * from public.badge_progress('${BOB}')`,
        `update public.watch_entries set bulk_status = null`,
        `insert into public.watch_entries (user_id, title_id, bulk_status) select '${ALICE}', id, 'dropped' from public.titles limit 1`,
      ]) await assert.rejects(as(user, sql), DENIED, sql);
    }
    await assert.rejects(as(null, 'select * from public.my_badges()'), DENIED);
    await assert.rejects(as(null, 'select * from public.user_badges'), DENIED);
  });

  test('mes badges sont cachés aux autres, sauf si je le choisis, et jamais à une personne bloquée', async () => {
    const seenByBob = async () => (await as(BOB, `select * from public.user_badges where user_id = '${ALICE}'`)).length;
    await follow(ALICE, films(1, 1), 'watchlist');
    assert.equal((await as(ALICE, 'select * from public.user_badges')).length, 1);
    assert.equal(await seenByBob(), 0);
    await as(BOB, `update public.profiles set show_badges = true where id = '${ALICE}'`); // sans effet : pas son profil
    assert.equal(await seenByBob(), 0);
    await as(ALICE, `update public.profiles set show_badges = true where id = '${ALICE}'`);
    assert.equal(await seenByBob(), 1);
    await as(ALICE, `update public.profiles set is_private = true where id = '${ALICE}'`);
    assert.equal(await seenByBob(), 0);
    await as(ALICE, `update public.profiles set is_private = false where id = '${ALICE}'`);
    await as(ALICE, `insert into public.blocks (blocker_id, blocked_id) values ('${ALICE}', '${BOB}')`);
    assert.equal(await seenByBob(), 0);
  });
});

test('sur une base déjà utilisée : badges mérités donnés, huit « OK », deux lancements sans effet', async () => {
  await db.close();
  db = await createDatabase(files.filter((name) => name < '09d'));
  await follow(ALICE, films(1, 10), 'completed');
  assert.deepEqual((await db.exec(SQL_09D)).at(-1).rows.map((r) => r.resultat), Array(8).fill('OK'));
  assert.deepEqual([await earned(ALICE), await earned(BOB)], [['dix_films', 'premier_titre'], []]);
  const photo = await rows('select * from public.user_badges order by badge_id');
  assert.deepEqual((await db.exec(SQL_09D)).at(-1).rows.map((r) => r.resultat), Array(8).fill('OK'));
  assert.deepEqual(await rows('select * from public.user_badges order by badge_id'), photo);
});

test('my_badges : 20 appels par minute, puis une liste vide ; les autres ne sont pas gênés', async () => {
  const count = async (user) => (await as(user, 'select * from public.my_badges()')).length;
  for (let i = 1; i <= 20; i++) assert.equal(await count(ALICE), 7);
  assert.equal(await count(ALICE), 0);
  assert.equal(await count(BOB), 7);
  await follow(ALICE, films(1, 1), 'watchlist'); // les badges se gagnent quand même
  assert.deepEqual(await earned(ALICE), ['premier_titre']);
  await db.exec("update public.rate_events set created_at = created_at - interval '61 seconds'");
  assert.equal(await count(ALICE), 7);
  assert.deepEqual((await db.exec(SQL_09E)).at(-1).rows.map((r) => r.resultat), ['OK', 'OK', 'OK']);
});

test('09e relançable : badges gagnés intacts, limite remise après un 09d, refus propre avant le 09d', async () => {
  const limited = async () => (await rows(`select prosrc like '%rate_events%' as r from pg_proc where oid = 'public.my_badges()'::regprocedure`))[0].r;
  await follow(ALICE, films(1, 10), 'completed');
  const photo = await rows('select * from public.user_badges order by badge_id');
  assert.equal(photo.length, 2);
  await db.exec(SQL_09D);
  assert.equal(await limited(), false);
  for (let i = 0; i < 2; i++) await db.exec(SQL_09E);
  assert.equal(await limited(), true);
  assert.deepEqual(await rows('select * from public.user_badges order by badge_id'), photo);

  await db.close();
  db = await createDatabase(files.filter((name) => name < '09d'));
  await assert.rejects(db.exec(SQL_09E), /Lance d'abord le fichier 09d_badges\.sql/);
  await db.exec('rollback');
  assert.equal((await rows("select to_regprocedure('public.my_badges()') as f"))[0].f, null);
  await db.exec(SQL_09D); // l'ordre normal marche ensuite
  assert.deepEqual((await db.exec(SQL_09E)).at(-1).rows.map((r) => r.resultat), ['OK', 'OK', 'OK']);
});
