// Tests du quiz à 10 questions et de la pause réglable (fichier SQL 09).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
const SQL_09 = read('migrations/09_quiz_dix_questions.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const TODAY = `(now() at time zone 'utc')::date`;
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
  await base.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}')`);
  return base;
}
const before = await createDatabase(files.filter((name) => name < '09')); // la vraie base avant le 09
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
const call = async (user, fn) => (await as(user, `select public.${fn} as r`))[0].r;
const daily = (user) => call(user, 'daily_challenge()');
const todayId = async () => (await rows(`select public.arena_ensure_daily(${TODAY}) as id`))[0].id;
const next = async (user) => call(user, `next_round('${await todayId()}')`);
const answer = async (user, position, response) =>
  call(user, `answer_round('${await todayId()}', ${position}, ${response === null ? 'null' : `'${JSON.stringify(response)}'`})`);
const gameXp = async (user) =>
  Number((await rows(`select coalesce(sum(amount), 0) as n from public.xp_events where user_id = '${user}' and reason = 'daily_challenge'`))[0].n);

async function addQuestions(count, prefix = 'Q', status = 'validée') {
  await db.exec(`insert into public.quiz_questions
    (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
    select '${prefix}' || n || ' : question de test ?', 'JUSTE ' || n, 'faux A' || n, 'faux B' || n, 'faux C' || n,
           'EXPLICATION ' || n, 'https://exemple.test/' || n from generate_series(1, ${count}) n;
    update public.quiz_questions set status = '${status}' where question like '${prefix}%';`);
}
const right = (r) => ({ choice: r.view.choices.findIndex((text) => text.startsWith('JUSTE')) });
const wrong = (r) => ({ choice: r.view.choices.findIndex((text) => text.startsWith('faux')) });
const setting = (name, value) => db.exec(`update public.arena_formats set ${name} = ${value} where id = 'quiz'`);
// Les questions tirées, jour par jour.
async function simulate(days) {
  await db.exec(`select public.arena_ensure_daily(${TODAY} + n) from generate_series(0, ${days - 1}) n`);
  const found = await rows(`select c.day - ${TODAY} as day, q.question from public.arena_rounds r
    join public.arena_challenges c on c.id = r.challenge_id join public.quiz_questions q on q.id = r.question_id order by 1, r.position`);
  return Array.from({ length: days }, (_, day) => found.filter((r) => r.day === day).map((r) => r.question));
}
const daysBetweenRepeats = (sets) => {
  const last = new Map();
  let shortest = Infinity;
  sets.forEach((questions, day) => questions.forEach((q) => {
    if (last.has(q)) shortest = Math.min(shortest, day - last.get(q));
    last.set(q, day);
  }));
  return shortest;
};

describe('Quiz à 10 questions', () => {
  beforeEach(() => addQuestions(10));

  test('sans-faute rapide : 1000 points, 30 XP, et l’app reste sous la limite d’appels', async () => {
    let total = 0;
    for (let i = 1; i <= 10; i++) {
      await daily(ALICE).then((d) => assert.deepEqual([d.total, d.answered], [10, i - 1]));
      await db.exec("delete from public.rate_events where id = (select max(id) from public.rate_events)"); // appel du test
      const r = await next(ALICE);
      assert.deepEqual([r.position, r.total, r.seconds_total], [i, 10, 20]);
      const result = await answer(ALICE, i, right(r));
      assert.deepEqual([result.points, result.finished], [100, i === 10]);
      total += result.xp_gained;
    }
    const end = await next(ALICE);
    assert.deepEqual([end.status, end.score, end.correct, end.total, end.xp, end.results.length], ['finished', 1000, 10, 10, 30, 10]);
    assert.deepEqual([total, await gameXp(ALICE)], [30, 30]);
    assert.ok((await rows("select count(*)::int as n from public.rate_events where kind = 'arena'"))[0].n <= 21);
  });

  test('XP selon le nombre de bonnes réponses : jamais plus de 25 sans le sans-faute', async () => {
    const expected = [0, 2, 5, 7, 10, 12, 15, 17, 20, 22, 30];
    for (const good of [0, 3, 9]) {
      const user = `5555555${good}-0000-0000-0000-000000000000`;
      await db.exec(`insert into auth.users (id) values ('${user}')`);
      for (let i = 1; i <= 10; i++) {
        const r = await next(user);
        await answer(user, i, i <= good ? right(r) : wrong(r));
      }
      assert.deepEqual([await gameXp(user), (await daily(user)).score], [expected[good], good * 100]);
    }
  });
});

describe('Passage de 5 à 10', () => {
  beforeEach(async () => {
    await db.close();
    db = await before.clone();
    await addQuestions(5);
  });

  test('le défi du jour garde ses 5 questions, demain en a 10, l’historique ne bouge pas', async () => {
    for (let i = 1; i <= 5; i++) { // Alice : partie finie avant le 09
      const r = await next(ALICE);
      await answer(ALICE, i, i <= 4 ? right(r) : wrong(r));
    }
    for (let i = 1; i <= 2; i++) await answer(BOB, i, right(await next(BOB))); // Bob : au milieu
    await next(BOB);
    const history = async () => JSON.stringify([await rows('select * from public.arena_answers order by attempt_id, position'),
      await rows('select * from public.arena_attempts order by user_id'), await rows('select * from public.arena_rounds order by position'), await gameXp(ALICE)]);
    const photo = await history();
    await addQuestions(5, 'N');
    const results = await db.exec(SQL_09);
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(8).fill('OK'));
    assert.equal(await history(), photo);

    const a = await daily(ALICE);
    assert.deepEqual([a.total, a.finished, a.correct, a.xp], [5, true, 4, 20]);
    for (let i = 3; i <= 5; i++) {
      const r = await next(BOB);
      assert.deepEqual([r.position, r.total], [i, 5]);
      const result = await answer(BOB, i, right(r));
      assert.deepEqual([result.points, result.finished], [200, i === 5]);
    }
    const b = await daily(BOB);
    assert.deepEqual([b.total, b.score, b.xp, b.finished], [5, 1000, 30, true]);

    await db.exec('update public.arena_challenges set day = day - 1; update public.arena_daily_xp set day = day - 1');
    const tomorrow = await daily(ALICE);
    assert.deepEqual([tomorrow.total, tomorrow.started], [10, false]);
  });

  test('avec 5 questions validées, demain n’a pas de quiz, et la vérification prévient', async () => {
    await daily(ALICE);
    const results = await db.exec(SQL_09);
    assert.equal(results.at(-1).rows[7].resultat, 'ATTENTION : 5 validée(s), il en faut 10');
    assert.equal((await daily(ALICE)).total, 5);
    await db.exec('update public.arena_challenges set day = day - 1');
    assert.deepEqual(await daily(ALICE), { status: 'no_challenge' });
  });

  test('le fichier passe deux fois sans effacer un réglage choisi ensuite', async () => {
    await db.exec(SQL_09);
    await setting('repeat_days', 30);
    await setting('daily_rounds', 12);
    await db.exec(SQL_09);
    assert.deepEqual(await rows("select daily_rounds, repeat_days from public.arena_formats where id = 'quiz'"), [{ daily_rounds: 12, repeat_days: 30 }]);
  });
});

describe('Pause et complément', () => {
  test('70 questions : 7 jours au moins entre deux passages', async () => {
    await addQuestions(70);
    const sets = await simulate(28);
    for (const questions of sets) assert.equal(new Set(questions).size, 10);
    assert.equal(new Set(sets.slice(0, 7).flat()).size, 70); // toutes nouvelles la première semaine
    assert.ok(daysBetweenRepeats(sets) >= 7);
  });

  test('le réglage est bien suivi : 300 questions et 30 jours', async () => {
    await addQuestions(300);
    await setting('repeat_days', 30);
    assert.ok(daysBetweenRepeats(await simulate(45)) >= 30);
  });

  test('test du test : avec une pause plus courte, des questions reviennent plus tôt', async () => {
    await addQuestions(70);
    await setting('repeat_days', 1);
    assert.ok(daysBetweenRepeats(await simulate(28)) < 7);
  });

  test('pas assez de fraîches : on complète avec les plus anciennes', async () => {
    await addQuestions(25);
    const [one, two, three] = await simulate(3);
    const reused = three.filter((q) => one.includes(q) || two.includes(q));
    assert.equal(reused.length, 5);
    for (const q of reused) assert.ok(one.includes(q)); // jamais celles d'hier
  });

  test('avec 10 questions seulement, il y a un défi complet tous les jours', async () => {
    await addQuestions(10);
    for (const questions of await simulate(12)) assert.equal(new Set(questions).size, 10);
  });

  test('9 validées : no_challenge, même avec des brouillons, des retirées et un thème privé', async () => {
    await addQuestions(9);
    await addQuestions(20, 'B', 'brouillon');
    await addQuestions(20, 'R', 'retirée');
    await addQuestions(20, 'P');
    await db.exec(`insert into public.themes (name, family, type, visibility, owner_id, is_active) values ('T', 'F', 'x', 'prive', '${BOB}', true);
      update public.quiz_questions set theme_id = (select id from public.themes) where question like 'P%'`);
    assert.deepEqual(await daily(ALICE), { status: 'no_challenge' });
    await db.exec("update public.quiz_questions set status = 'validée' where question like 'B1 %'");
    const sets = await simulate(5);
    for (const q of sets.flat()) assert.match(q, /^(Q|B1 )/);
  });
});

test('les réglages et le tirage restent fermés à l’app', async () => {
  for (const user of [ALICE, null]) {
    await assert.rejects(as(user, 'select repeat_days from public.arena_formats'), DENIED);
    await assert.rejects(as(user, 'update public.arena_formats set repeat_days = 0'), DENIED);
    await assert.rejects(as(user, `select public.arena_quiz_draw('${ALICE}', 1, 10, current_date)`), DENIED);
  }
});
