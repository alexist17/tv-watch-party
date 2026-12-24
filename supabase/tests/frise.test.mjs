// Tests de sécurité de La Frise et de « Lequel d'abord ? » (fichier SQL 10).
// Lancer avec : npm run test:db
//
// Même principe que les autres : une base temporaire en mémoire, les vrais
// fichiers SQL, et des demandes faites comme par un tricheur sans l'app.

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
const SQL_10 = read('migrations/10_frise.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const TODAY = `(now() at time zone 'utc')::date`;
const DENIED = /permission denied/;
let db;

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
for (const name of files) await model.exec(read(`migrations/${name}`));
await model.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}')`);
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
const call = async (user, fn) => (await as(user, `select public.${fn} as r`))[0].r;
const daily = (user) => call(user, 'daily_challenge()');
const todayId = async () => (await rows(`select public.arena_ensure_daily(${TODAY}) as id`))[0].id;
const next = async (user) => call(user, `next_round('${await todayId()}')`);
const answer = async (user, position, response) =>
  call(user, `answer_round('${await todayId()}', ${position}, ${response === null ? 'null' : `'${JSON.stringify(response)}'`})`);
const practice = (user, format) => call(user, `practice_game('${format}')`);
const gameXp = async (user) =>
  Number((await rows(`select coalesce(sum(amount), 0) as n from public.xp_events where user_id = '${user}' and reason = 'daily_challenge'`))[0].n);

// Des films de test : le film 7 est sorti en 1907. "same" = combien par année.
async function addFilms(count, { validate = true, same = 1 } = {}) {
  await db.exec(`insert into public.arena_films (title, release_year, source_url)
    select 'Film ' || n, 1901 + (n - 1) / ${same}, 'https://exemple.test/' || n from generate_series(1, ${count}) n`);
  if (validate) await db.exec(`update public.arena_films set status = 'validée'`);
}
const only = (format) => db.exec(`update public.arena_formats set is_active = (id = '${format}')`);
const number = (title) => Number(title.split(' ')[1]);
const solve = (r) => r.view.films.map((title, index) => [number(title), index]).sort((a, b) => a[0] - b[0]).map(([, index]) => index);
const swap = (list, i, j) => list.map((value, k) => (k === i ? list[j] : k === j ? list[i] : value));
const oldest = (r) => ({ choice: solve(r)[0] });

describe('La Frise', () => {
  beforeEach(async () => {
    await only('frise');
    await addFilms(30);
  });

  test('PREUVE : les années et l’ordre restent cachés jusqu’à la réponse', async () => {
    const before = await daily(ALICE);
    assert.deepEqual([before.format, before.total, before.seconds, before.results], ['frise', 4, 30, []]);
    const r = await next(ALICE);
    assert.deepEqual(Object.keys(r.view), ['films']);
    assert.equal(r.view.films.length, 4);
    for (const title of r.view.films) assert.equal(typeof title, 'string');
    assert.doesNotMatch(JSON.stringify(r).replace(r.challenge_id, ''), /19\d\d|exemple\.test|year|item/);
    for (const table of ['arena_films', 'arena_round_films']) {
      for (const user of [ALICE, null]) {
        await assert.rejects(as(user, `select * from public.${table}`), DENIED);
        await assert.rejects(as(user, `update public.${table} set release_year = 2000`), DENIED);
      }
    }
    const result = await answer(ALICE, 1, { order: swap(solve(r), 0, 3) });
    assert.deepEqual(result.reveal.films.map((f) => f.title), r.view.films);
    for (const f of result.reveal.films) assert.equal(f.year, 1900 + number(f.title));
  });

  test('ordre incomplet, en double ou mal écrit : refusé, et la manche reste ouverte', async () => {
    const r = await next(ALICE);
    for (const bad of [{ order: [0, 1, 2] }, { order: [0, 1, 2, 2] }, { order: [0, 1, 2, 4] }, { order: [0, 1, 2, 3, 0] },
      { order: [0, 1, 2, '3'] }, { order: [0, 1, 2, 2.5] }, { order: null }, { order: 'x' }, { order: [0, 1, 2, 3], x: 1 }, {}, [0, 1, 2, 3], 0, 'x', { choice: 0 }]) {
      assert.deepEqual(await answer(ALICE, 1, bad), { status: 'invalid' }, JSON.stringify(bad));
    }
    assert.equal((await answer(ALICE, 1, { order: solve(r) })).is_correct, true);
  });

  test('sans-faute : 1000 points et 30 XP ; deux voisins inversés : la moitié', async () => {
    for (let i = 1; i <= 4; i++) await answer(ALICE, i, { order: solve(await next(ALICE)) });
    const a = await daily(ALICE);
    assert.deepEqual([a.finished, a.score, a.correct, a.xp], [true, 1000, 4, 30]);

    const r = await next(BOB);
    const almost = await answer(BOB, 1, { order: swap(solve(r), 1, 2) });
    assert.deepEqual([almost.is_correct, almost.points, almost.xp_gained], [false, 125, 3]);
    const far = await answer(BOB, 2, { order: solve(await next(BOB)).reverse() });
    assert.deepEqual([far.points, far.xp_gained], [0, 0]);
    assert.deepEqual([(await answer(BOB, 3, null)).status], ['not_served']);
    await next(BOB);
    assert.deepEqual((await answer(BOB, 3, null)).reveal.order, null); // temps écoulé
  });

  test('taper au hasard ne rapporte presque rien : 7/48 des points en moyenne', async () => {
    const grades = await rows(`select public.arena_frise_grade(null, '{2,0,3,1}', jsonb_build_object('order', jsonb_build_array(a, b, c, d)))::float as g
      from generate_series(0, 3) a, generate_series(0, 3) b, generate_series(0, 3) c, generate_series(0, 3) d
      where a not in (b, c, d) and b not in (c, d) and c <> d`);
    const count = (g) => grades.filter((row) => row.g === g).length;
    assert.deepEqual([grades.length, count(1), count(0.5), count(0)], [24, 1, 3, 20]);
  });

  test('tout le monde a les mêmes films, dans un ordre d’affichage différent', async () => {
    const orders = new Set();
    let films;
    for (let i = 0; i < 12; i++) {
      const user = `444444${String(i).padStart(2, '0')}-0000-0000-0000-000000000000`;
      await db.exec(`insert into auth.users (id) values ('${user}')`);
      const r = await next(user);
      orders.add(r.view.films.join());
      films ??= [...r.view.films].sort().join();
      assert.equal([...r.view.films].sort().join(), films);
    }
    assert.ok(orders.size > 3);
  });

  test('corriger un film ne change pas un défi déjà commencé', async () => {
    const r = await next(ALICE);
    await db.exec('update public.arena_films set release_year = 3900 - release_year');
    assert.equal((await answer(ALICE, 1, { order: solve(r) })).is_correct, true);
  });
});

describe('Lequel d’abord ?', () => {
  beforeEach(async () => {
    await only('lequel');
    await addFilms(30);
  });

  test('10 duels sans-faute : 1000 points et 30 XP ; années cachées avant', async () => {
    for (let i = 1; i <= 10; i++) {
      const r = await next(ALICE);
      assert.deepEqual([r.total, r.seconds_total, Object.keys(r.view), r.view.films.length], [10, 6, ['films'], 2]);
      const result = await answer(ALICE, i, oldest(r));
      assert.deepEqual([result.is_correct, result.reveal.films.length, result.reveal.choice], [true, 2, oldest(r).choice]);
    }
    const a = await daily(ALICE);
    assert.deepEqual([a.score, a.xp, a.finished], [1000, 30, true]);
    assert.ok((await rows(`select count(*)::int as n from public.rate_events where kind = 'arena'`))[0].n < 30);
  });

  test('le plus récent est faux, les réponses mal écrites sont refusées', async () => {
    const r = await next(ALICE);
    for (const bad of [{ choice: 2 }, { choice: -1 }, { choice: '0' }, { choice: 0, x: 1 }, {}, 0, { order: [0, 1] }]) {
      assert.deepEqual(await answer(ALICE, 1, bad), { status: 'invalid' }, JSON.stringify(bad));
    }
    const result = await answer(ALICE, 1, { choice: 1 - oldest(r).choice });
    assert.deepEqual([result.is_correct, result.points], [false, 0]);
  });
});

describe('Composition des défis', () => {
  const pick = (groups, size, isPractice = false) => rows(`select * from public.arena_pick_films(${TODAY}, ${groups}, ${size}, ${isPractice})`);

  test('jamais deux films de la même année dans une manche, même avec peu d’années', async () => {
    await addFilms(40, { same: 10 }); // 4 années seulement, 10 films chacune
    for (const [groups, size] of [[4, 4], [10, 2]]) {
      for (let i = 0; i < 25; i++) {
        const films = await pick(groups, size);
        assert.equal(films.length, groups * size);
        assert.equal(new Set(films.map((f) => f.film)).size, films.length); // aucun film en double
        for (let g = 1; g <= groups; g++) {
          const years = films.filter((f) => f.grp === g).sort((a, b) => a.item - b.item).map((f) => f.film_year);
          assert.equal(new Set(years).size, size);
          assert.deepEqual(years, [...years].sort());
        }
      }
    }
  });

  test('un brouillon, un film retiré ou d’un thème privé ne sort jamais ; il en faut 16', async () => {
    await only('frise');
    await addFilms(16, { validate: false });
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await db.exec(`update public.arena_films set status = 'validée' where title <> 'Film 1'`);
    assert.equal((await daily(ALICE)).status, 'no_challenge'); // 15 films
    await db.exec(`update public.arena_films set status = 'validée'`);
    await db.exec(`insert into public.themes (name, family, type, visibility, owner_id, is_active) values ('x', 'x', 'x', 'prive', '${BOB}', true);
      update public.arena_films set theme_id = (select id from public.themes) where title = 'Film 1'`);
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await db.exec(`update public.arena_films set theme_id = null, status = 'retirée' where title = 'Film 1'`);
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    assert.equal((await rows('select 1 from public.arena_rounds')).length, 0); // aucun défi à moitié créé
    await db.exec(`update public.arena_films set status = 'validée'`);
    assert.equal((await daily(ALICE)).format, 'frise');
  });

  test('un film arrive toujours en brouillon, et le modifier l’y remet', async () => {
    await db.exec(`insert into public.arena_films (title, release_year, status) values ('Sans source', 1999, 'validée')`);
    const film = async () => (await rows('select * from public.arena_films'))[0];
    assert.equal((await film()).status, 'brouillon');
    await assert.rejects(db.exec(`update public.arena_films set status = 'validée'`), /check constraint/);
    await db.exec(`update public.arena_films set source_url = 'https://exemple.test/1', status = 'validée'`);
    assert.ok((await film()).validated_at);
    await db.exec('update public.arena_films set release_year = 1998');
    assert.deepEqual([(await film()).status, (await film()).validated_at], ['brouillon', null]);
  });

  test('sur 30 jours, les trois jeux alternent et les films tournent', async () => {
    await addFilms(40);
    await db.exec(`insert into public.quiz_questions (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
      select 'Question de test ' || n || ' ?', 'J' || n, 'A' || n, 'B' || n, 'C' || n, 'E', 'https://exemple.test' from generate_series(1, 60) n;
      update public.quiz_questions set status = 'validée'; select public.arena_ensure_daily(${TODAY} + n) from generate_series(1, 30) n`);
    const days = (await rows('select format from public.arena_challenges order by day')).map((d) => d.format);
    assert.equal(days.length, 30);
    days.forEach((format, i) => assert.notEqual(format, days[i - 1]));
    for (const format of ['quiz', 'frise', 'lequel']) assert.equal(days.filter((d) => d === format).length, 10);
    assert.equal((await rows('select distinct film_id from public.arena_round_films')).length, 40);
  });
});

describe('Entraînement', () => {
  test('aucun film du jour, aucune trace, aucun XP', async () => {
    await only('frise');
    await addFilms(30);
    for (let i = 0; i < 10; i++) {
      const game = await practice(ALICE, 'frise');
      assert.deepEqual([game.status, game.rounds.length, game.seconds], ['ok', 3, 30]);
      const today = (await rows('select title from public.arena_round_films')).map((f) => f.title);
      assert.equal(today.length, 16);
      for (const r of game.rounds) {
        assert.equal(r.view.films.length, 4);
        assert.deepEqual(r.solution.films.map((f) => f.title), r.view.films);
        for (const title of r.view.films) assert.ok(!today.includes(title), `film du jour : ${title}`);
      }
    }
    assert.deepEqual([(await rows('select 1 from public.arena_attempts')).length, await gameXp(ALICE)], [0, 0]);
    assert.equal((await rows(`select 1 from public.user_stats where user_id = '${ALICE}' and xp > 0`)).length, 0);
  });

  test('10 par minute, sans jamais bloquer le vrai défi ; jeu inconnu, quiz et visiteur refusés', async () => {
    await addFilms(36);
    assert.equal((await practice(ALICE, 'lequel')).rounds.length, 5);
    for (const format of ['quiz', 'x', '']) assert.deepEqual(await practice(ALICE, format), { status: 'not_available' });
    for (let i = 0; i < 6; i++) await practice(ALICE, 'lequel');
    for (let i = 0; i < 30; i++) assert.deepEqual(await practice(ALICE, 'lequel'), { status: 'too_fast' });
    assert.equal((await daily(ALICE)).status, 'ok');
    assert.equal((await practice(BOB, 'lequel')).status, 'ok');
    await assert.rejects(practice(null, 'frise'), DENIED);
  });

  test('pas assez de films : une réponse calme, pas d’erreur', async () => {
    await only('frise');
    await addFilms(20); // 16 pour le défi, il en reste 4
    assert.deepEqual(await practice(ALICE, 'frise'), { status: 'no_content' });
  });
});

describe('Fichiers', () => {
  test('le 10 passe deux fois, garde les données et affiche six OK', async () => {
    await addFilms(30);
    await db.exec(`update public.arena_formats set is_active = false where id = 'quiz'`);
    await next(ALICE);
    const dump = async () => JSON.stringify([await rows('select * from public.arena_films order by id'), await rows('select * from public.arena_formats order by id'),
      await rows('select * from public.arena_round_films order by round_id, item'), await rows('select * from public.arena_answers')]);
    const before = await dump();
    const results = await db.exec(SQL_10);
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(6).fill('OK'));
    assert.equal(await dump(), before);
  });

  test('les films du paquet 1 arrivent en brouillon, avec leur source', async () => {
    const pack = read('content/films_brouillons_01.sql');
    await db.exec(pack);
    await db.exec(pack);
    const films = await rows('select * from public.arena_films');
    assert.equal(films.length, 38);
    for (const f of films) assert.deepEqual([f.status, /^https:\/\/fr\.wikipedia\.org\//.test(f.source_url)], ['brouillon', true]);
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await db.exec(`update public.arena_films set status = 'validée'`); // ce que fera l'utilisateur
    for (const format of ['frise', 'lequel']) assert.equal((await practice(ALICE, format)).status, 'ok');
  });

  test('outil de test : change le jeu du jour, ou ne change rien', async () => {
    const tool = read('dev/choisir_le_jeu_du_jour.sql');
    const choose = (format) => db.exec(tool.replace("'CHOISIS'", `'${format}'`));
    await addFilms(30);
    const first = await todayId();
    await assert.rejects(db.exec(tool), /Rien n'a changé/);
    await assert.rejects(choose('quiz'), /Pas assez de contenu/); // aucune question validée
    assert.equal(await todayId(), first);
    for (const format of ['frise', 'lequel']) {
      assert.deepEqual((await choose(format)).at(-1).rows.map((r) => r.jeu), [format]);
      await next(ALICE);
      assert.equal((await daily(ALICE)).format, format);
    }
  });
});
