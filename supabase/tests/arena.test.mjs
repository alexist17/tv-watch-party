// Tests de sécurité du moteur de défis (fichier SQL 08).
// Lancer avec : npm run test:db
//
// Même principe que discussions.test.mjs : une base temporaire en mémoire, les
// vrais fichiers SQL, et des demandes faites comme par un tricheur sans l'app.

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const MIGRATIONS = new URL('../migrations/', import.meta.url);
const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();
const readSql = (name) => readFileSync(new URL(name, MIGRATIONS), 'utf8');
const SQL_08 = '08_moteur_defis.sql';

const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const ADMIN = '33333333-3333-3333-3333-333333333333';
const TODAY = `(now() at time zone 'utc')::date`;
const TABLES = ['arena_formats', 'arena_challenges', 'arena_rounds', 'arena_attempts', 'arena_answers', 'arena_daily_xp'];
const DENIED = /permission denied/;

let db;

async function createDatabase(migrations = files) {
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
  for (const name of migrations) await base.exec(readSql(name));
  await base.exec(`
    insert into auth.users (id) values ('${ALICE}'), ('${BOB}'), ('${ADMIN}');
    insert into public.user_roles values ('${ADMIN}', 'admin');
  `);
  return base;
}

// Exécute une requête comme une personne connectée (ou un visiteur si user est null).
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
const next = async (user, id) => call(user, `next_round('${id ?? (await todayId())}')`);
const answer = async (user, position, response, id) =>
  call(user, `answer_round('${id ?? (await todayId())}', ${position}, ${response === null ? 'null' : `'${JSON.stringify(response)}'`})`);
const stats = async (user) => (await rows(`select * from public.user_stats where user_id = '${user}'`))[0];
const gameXp = async (user) =>
  Number((await rows(`select coalesce(sum(amount), 0) as n from public.xp_events where user_id = '${user}' and reason in ('daily_quiz', 'daily_challenge')`))[0].n);
const wait = (user, seconds) => db.exec(`update public.arena_answers a set served_at = served_at - interval '${seconds} seconds'
  from public.arena_attempts t where t.id = a.attempt_id and t.user_id = '${user}' and a.answered_at is null`);

// Des questions de test. Les textes disent eux-mêmes lesquels sont justes.
async function addQuestions(count, { validate = true, prefix = 'Q' } = {}) {
  await db.exec(`insert into public.quiz_questions
    (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
    select '${prefix}' || n || ' : question de test ?', 'JUSTE ' || n, 'faux A' || n, 'faux B' || n, 'faux C' || n,
           'EXPLICATION ' || n, 'https://exemple.test/' || n from generate_series(1, ${count}) n`);
  if (validate) await db.exec(`update public.quiz_questions set status = 'validée' where question like '${prefix}%'`);
}

const right = (r) => ({ choice: r.view.choices.findIndex((text) => text.startsWith('JUSTE')) });
const wrong = (r) => ({ choice: r.view.choices.findIndex((text) => text.startsWith('faux')) });

async function play(user, goodAnswers) {
  for (let i = 1; i <= 5; i++) {
    const r = await next(user);
    await answer(user, i, i <= goodAnswers ? right(r) : wrong(r));
  }
}

// Un deuxième jeu, inventé pour les tests : « tape 1 ». Il prouve qu'on peut
// ajouter un jeu sans toucher au moteur. "stock" = a-t-il du contenu ?
async function addTestGame({ stock = true, id = 'essai' } = {}) {
  await db.exec(`
    insert into public.arena_formats (id, daily_rounds, seconds) values ('${id}', 4, 30);
    create function public.arena_${id}_draw(c uuid, s integer, r integer, d date) returns boolean language plpgsql as $$
    begin
      if not ${stock} then return false; end if;
      insert into public.arena_rounds (challenge_id, set_no, position) select c, s, n from generate_series(1, r) n;
      return true;
    end $$;
    create function public.arena_${id}_shuffle(r uuid) returns smallint[] language sql as $$ select '{0}'::smallint[] $$;
    create function public.arena_${id}_view(r uuid, o smallint[]) returns jsonb language sql as $$ select '{"texte": "tape 1"}'::jsonb $$;
    create function public.arena_${id}_grade(r uuid, o smallint[], a jsonb) returns numeric language sql
      as $$ select case a when '{"n": 1}' then 1 when '{"n": 2}' then 0.5 when '{"n": 3}' then 0 end $$;
    create function public.arena_${id}_reveal(r uuid, o smallint[], a jsonb) returns jsonb language sql as $$ select '{"solution": 1}'::jsonb $$;`);
}

// La règle la plus importante, écrite une fois pour pouvoir être testée elle-même.
// Les quatre choix contiennent forcément la bonne réponse : ce qui ne doit jamais
// sortir, c'est l'indication de LAQUELLE est la bonne.
async function assertNoAnswerLeak(user) {
  const before = await daily(user);
  assert.deepEqual(before.results, [], 'le bilan dévoile une manche');
  assert.doesNotMatch(JSON.stringify(before), /JUSTE|EXPLICATION|exemple\.test/, 'le bilan dévoile la réponse');

  const r = await next(user);
  assert.deepEqual(Object.keys(r).sort(),
    ['challenge_id', 'format', 'position', 'seconds_left', 'seconds_total', 'status', 'total', 'view'],
    'la manche contient un champ imprévu');
  assert.deepEqual(Object.keys(r.view).sort(), ['choices', 'question'], 'la manche contient un champ imprévu');
  assert.equal(r.view.choices.length, 4);
  assert.doesNotMatch(JSON.stringify(r), /EXPLICATION|exemple\.test/, 'la manche dévoile l’explication ou la source');

  const during = await daily(user); // manche reçue, pas encore répondue
  assert.deepEqual(during.results, [], 'le bilan dévoile la manche en cours');
  return r;
}

// Tous les fichiers SQL, avec un quiz ramené à 5 questions : ces tests vérifient
// que le moteur marche toujours ainsi. Les 10 questions sont dans dix.test.mjs.
const model = await createDatabase();
await model.exec("update public.arena_formats set daily_rounds = 5 where id = 'quiz'");
beforeEach(async () => {
  db = await model.clone();
});
afterEach(() => db.close());

const functionSource = (name, end) => {
  const source = readSql(SQL_08);
  const start = source.indexOf(`create or replace function public.${name}`);
  return source.slice(start, source.indexOf(end, start) + end.length);
};

describe('Bonnes réponses secrètes', () => {
  beforeEach(() => addQuestions(5));

  test('PREUVE : aucun moyen de connaître la bonne réponse avant d’avoir répondu', async () => {
    const r = await assertNoAnswerLeak(ALICE);
    assert.deepEqual(await answer(ALICE, 2, { choice: 0 }), { status: 'not_served' }); // manche pas encore reçue
    for (const bad of [{ choice: 9 }, { choice: -1 }, { choice: 1.5 }, { choice: '1' }, { choice: null }, { choice: 1, x: 1 }, {}, [0], 0, 'x']) {
      assert.deepEqual(await answer(ALICE, 1, bad), { status: 'invalid' }, JSON.stringify(bad));
    }
    // Lire les tables directement est interdit, même pour un administrateur.
    for (const user of [ALICE, ADMIN, null]) {
      for (const table of [...TABLES, 'quiz_questions', 'quiz_answers', 'daily_questions']) {
        await assert.rejects(as(user, `select * from public.${table}`), DENIED);
      }
      await assert.rejects(as(user, 'select item_order from public.arena_answers'), DENIED);
    }
    // Après la réponse, et seulement là, la solution arrive.
    const result = await answer(ALICE, 1, wrong(r));
    assert.equal(result.reveal.correct_choice, right(r).choice);
    assert.match(result.reveal.explanation, /EXPLICATION/);
    assert.equal((await daily(ALICE)).results.length, 1);
    await assertNoAnswerLeak(BOB); // la réponse d'Alice n'ouvre rien à Bob
  });

  test('test du test : si le bilan oublie sa condition, la preuve échoue', async () => {
    await db.exec(functionSource('arena_summary', 'end $$;').replace(' and a.answered_at is not null', ''));
    await assert.rejects(assertNoAnswerLeak(ALICE), /manche en cours/);
  });

  test('test du test : si la manche contient l’ordre secret, la preuve échoue', async () => {
    await db.exec(functionSource('next_round', 'end $$;').replace(`'view', view`, `'view', view, 'order', current_answer.item_order`));
    await assert.rejects(assertNoAnswerLeak(ALICE), /champ imprévu/);
  });

  test('on ne peut rien écrire dans les tables', async () => {
    await next(ALICE);
    for (const user of [ALICE, ADMIN, null]) {
      await assert.rejects(as(user, 'update public.arena_attempts set score = 1000'), DENIED);
      await assert.rejects(as(user, 'update public.arena_answers set is_correct = true'), DENIED);
      await assert.rejects(as(user, 'delete from public.arena_attempts'), DENIED);
      await assert.rejects(as(user, `insert into public.arena_challenges (day, format) values (current_date + 1, 'quiz')`), DENIED);
      await assert.rejects(as(user, 'update public.arena_daily_xp set xp = 0'), DENIED);
    }
  });

  test('un visiteur non connecté ne reçoit rien', async () => {
    const id = await todayId();
    for (const fn of ['daily_challenge()', `next_round('${id}')`, `answer_round('${id}', 1, '{"choice":0}')`]) {
      await assert.rejects(call(null, fn), DENIED);
    }
  });

  test('toutes les fonctions internes et l’ancien quiz sont interdits à l’app', async () => {
    const open = await rows(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'arena%' or p.proname like '%quiz%' or p.proname = 'award_xp')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`);
    assert.deepEqual(open, []);
    await assert.rejects(call(ALICE, `arena_grant_xp('${ALICE}', current_date, 30)`), DENIED);
    await assert.rejects(call(ALICE, 'next_quiz_question()'), DENIED);
  });
});

describe('Mélange et chronomètre', () => {
  beforeEach(() => addQuestions(5));

  test('l’ordre est tiré au sort pour chaque joueur, et la bonne réponse prend toutes les places', async () => {
    const orders = new Set();
    const places = new Set();
    for (let i = 0; i < 30; i++) {
      const user = `444444${String(i).padStart(2, '0')}-0000-0000-0000-000000000000`;
      await db.exec(`insert into auth.users (id) values ('${user}')`);
      const r = await next(user);
      orders.add(r.view.choices.join('|'));
      places.add(right(r).choice);
    }
    assert.ok(orders.size > 8, `seulement ${orders.size} ordres différents`);
    assert.deepEqual([...places].sort(), [0, 1, 2, 3]);
  });

  test('redemander la même manche ne relance pas le chronomètre et garde le même ordre', async () => {
    const first = await next(ALICE);
    assert.ok(first.seconds_left > 19 && first.seconds_left <= 20);
    await wait(ALICE, 12);
    const again = await next(ALICE);
    assert.deepEqual([again.position, again.view], [first.position, first.view]);
    assert.ok(again.seconds_left <= 8 && again.seconds_left > 6);
    await wait(ALICE, 11); // 23 s depuis la PREMIÈRE livraison
    const late = await answer(ALICE, 1, right(first));
    assert.deepEqual([late.is_correct, late.is_late, late.points, late.xp_gained], [false, true, 0, 0]);
  });

  test('la marge de 2 secondes pour le réseau est acceptée, sans points de vitesse', async () => {
    const r = await next(ALICE);
    await wait(ALICE, 21);
    const result = await answer(ALICE, 1, right(r));
    assert.deepEqual([result.is_correct, result.points], [true, 167]);
  });

  test('app fermée : la manche est perdue et la partie reprend à la suivante', async () => {
    const first = await next(ALICE);
    await wait(ALICE, 60);
    assert.equal((await next(ALICE)).position, 2);
    const summary = await daily(ALICE);
    assert.deepEqual([summary.answered, summary.score, summary.time_ms, summary.results[0].your_answer], [1, 0, 20000, null]);
    assert.equal((await answer(ALICE, 1, right(first))).status, 'already_answered');
  });

  test('temps écoulé dans l’app : une réponse vide est fausse et définitive', async () => {
    const r = await next(ALICE);
    const empty = await answer(ALICE, 1, null);
    assert.deepEqual([empty.is_correct, empty.is_late], [false, true]);
    assert.equal((await answer(ALICE, 1, right(r))).is_correct, false);
    assert.equal(await gameXp(ALICE), 0);
  });
});

describe('Un seul essai', () => {
  beforeEach(() => addQuestions(12));

  test('la première réponse est définitive et l’XP n’est donné qu’une fois', async () => {
    const r = await next(ALICE);
    assert.equal((await answer(ALICE, 1, right(r))).xp_gained, 5);
    const again = await answer(ALICE, 1, right(r));
    assert.deepEqual([again.status, again.xp_gained], ['already_answered', 0]);
    const second = await next(ALICE);
    await answer(ALICE, 2, wrong(second));
    assert.equal((await answer(ALICE, 2, right(second))).is_correct, false);
    assert.equal(await gameXp(ALICE), 5);
  });

  test('impossible de rejouer le même jour', async () => {
    await play(ALICE, 3);
    const end = await next(ALICE);
    assert.deepEqual([end.status, end.correct, end.xp, end.finished], ['finished', 3, 15, true]);
    assert.equal((await rows('select 1 from public.arena_attempts')).length, 1);
    assert.equal(await gameXp(ALICE), 15);
  });

  test('tout le monde a les mêmes questions', async () => {
    const seen = { [ALICE]: [], [BOB]: [] };
    for (let i = 1; i <= 5; i++) {
      for (const user of [ALICE, BOB]) {
        seen[user].push((await next(user)).view.question);
        await answer(user, i, { choice: 0 });
      }
    }
    assert.deepEqual(seen[ALICE], seen[BOB]);
    assert.equal(new Set(seen[ALICE]).size, 5);
  });

  test('on ne peut jouer ni le défi d’hier, ni un défi inventé, ni celui d’un autre', async () => {
    const id = await todayId();
    await next(ALICE);
    assert.deepEqual(await answer(BOB, 1, { choice: 0 }, id), { status: 'not_served' }); // partie d'Alice
    assert.deepEqual(await next(ALICE, BOB), { status: 'not_available' }); // identifiant qui n'existe pas
    await db.exec('update public.arena_challenges set day = day - 1');
    assert.deepEqual(await next(ALICE, id), { status: 'not_available' });
  });
});

describe('Score sur 1000', () => {
  const points = async (correct, ms, seconds, rounds) =>
    (await rows(`select public.arena_points(${correct}, ${ms}, ${seconds}, ${rounds}) as p`))[0].p;

  test('une partie parfaite et rapide vaut exactement 1000', async () => {
    await addQuestions(5);
    await play(ALICE, 5);
    const summary = await daily(ALICE);
    assert.deepEqual([summary.score, summary.correct, summary.finished], [1000, 5, true]);
    assert.ok(summary.time_ms < 5000);
  });

  test('une bonne réponse de plus bat toujours la vitesse, à 5 comme à 10 questions', async () => {
    for (const rounds of [5, 10]) {
      const slow = await points(1, 20000, 20, rounds);
      const fast = await points(1, 0, 20, rounds);
      assert.equal(fast * rounds, 1000);
      assert.equal(await points(0, 0, 20, rounds), 0);
      for (let good = 1; good <= rounds; good++) assert.ok(good * slow > (good - 1) * fast, `${good} bonnes sur ${rounds}`);
    }
  });

  test('plus on répond vite, plus on marque', async () => {
    const values = [];
    for (const ms of [1000, 5000, 10000, 19000]) values.push(await points(1, ms, 20, 5));
    assert.deepEqual(values, [...values].sort((a, b) => b - a));
    assert.equal(new Set(values).size, 4);
  });
});

describe('Calendrier', () => {
  const simulate = async (days) => {
    for (let i = 0; i < days; i++) await db.exec(`select public.arena_ensure_daily('2027-01-01'::date + ${i})`);
    return (await rows('select format from public.arena_challenges order by day')).map((r) => r.format);
  };

  test('un seul tirage par jour, qui ne change plus', async () => {
    await addQuestions(5);
    await addTestGame();
    const first = await daily(ALICE);
    for (const user of [ALICE, BOB, ALICE]) assert.equal((await daily(user)).challenge_id, first.challenge_id);
    assert.equal((await rows('select 1 from public.arena_challenges')).length, 1);
    await assert.rejects(db.exec(`insert into public.arena_challenges (day, format) values (${TODAY}, 'quiz')`), /common_key/);
  });

  test('60 jours avec trois jeux prêts : jamais le même deux jours de suite', async () => {
    await addQuestions(150);
    await addTestGame();
    await addTestGame({ id: 'autre' });
    const formats = await simulate(60);
    assert.equal(formats.length, 60);
    formats.forEach((format, i) => assert.notEqual(format, formats[i - 1], `jour ${i + 1}`));
    assert.equal(new Set(formats).size, 3);
  });

  test('un seul jeu prêt : il revient tous les jours', async () => {
    await addQuestions(20);
    await addTestGame({ stock: false });
    assert.deepEqual(await simulate(4), ['quiz', 'quiz', 'quiz', 'quiz']);
  });

  test('plus assez de contenu : repli sur l’autre jeu, même deux jours de suite', async () => {
    await db.close();
    db = await createDatabase(files.filter((name) => name < '09')); // règle du 08, remplacée par le 09
    await addQuestions(5); // un seul quiz possible en 30 jours
    await addTestGame();
    const formats = await simulate(5);
    assert.equal(formats.filter((f) => f === 'quiz').length, 1);
    assert.equal(formats.length, 5);
  });

  test('aucun contenu : pas de défi, puis il apparaît dès que c’est validé', async () => {
    await addQuestions(5, { validate: false });
    assert.deepEqual(await daily(ALICE), { status: 'no_challenge' });
    assert.equal((await rows('select 1 from public.arena_challenges')).length, 0);
    await db.exec(`update public.quiz_questions set status = 'validée'`);
    assert.equal((await daily(ALICE)).status, 'ok');
  });

  test('un jeu désactivé ne sort pas', async () => {
    await addQuestions(5);
    await db.exec('update public.arena_formats set is_active = false');
    assert.equal((await daily(ALICE)).status, 'no_challenge');
  });

  test('pas de question répétée avant 30 jours, ni brouillon, ni retirée, ni thème privé', async () => {
    await db.close();
    db = await createDatabase(files.filter((name) => name < '09')); // règle du 08, remplacée par le 09
    await addQuestions(5);
    await todayId();
    await db.exec('update public.arena_challenges set day = day - 29');
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await db.exec('update public.arena_challenges set day = day - 1');
    await db.exec(`update public.quiz_questions set status = 'retirée' where question like 'Q1 %'`);
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await addQuestions(1, { prefix: 'P' });
    await db.exec(`insert into public.themes (name, family, type, visibility, owner_id, is_active) values ('T', 'F', 'x', 'prive', '${BOB}', true);
      update public.quiz_questions set theme_id = (select id from public.themes) where question like 'P%'`);
    assert.equal((await daily(ALICE)).status, 'no_challenge');
    await db.exec('update public.quiz_questions set theme_id = null');
    await db.exec(`update public.quiz_questions set status = 'validée' where question like 'P%'`);
    assert.equal((await daily(ALICE)).status, 'ok');
  });
});

describe('Ajouter un jeu', () => {
  beforeEach(() => addTestGame());

  test('un nouveau jeu fonctionne sans changer le moteur', async () => {
    const r = await next(ALICE);
    assert.deepEqual([r.format, r.total, r.seconds_total, r.view], ['essai', 4, 30, { texte: 'tape 1' }]);
    const perfect = await answer(ALICE, 1, { n: 1 });
    assert.deepEqual([perfect.is_correct, perfect.reveal], [true, { solution: 1 }]);
    await next(ALICE);
    const half = await answer(ALICE, 2, { n: 2 }); // réponse à moitié juste
    assert.equal(half.is_correct, false);
    assert.ok(half.points > 0 && half.points < perfect.points);
  });

  test('répondre avec le format d’un autre jeu est refusé', async () => {
    await next(ALICE);
    assert.deepEqual(await answer(ALICE, 1, { choice: 0 }), { status: 'invalid' });
  });
});

describe('Limite d’appels', () => {
  beforeEach(() => addQuestions(5));
  const traces = async () => (await rows(`select 1 from public.rate_events where user_id = '${ALICE}' and kind = 'arena'`)).length;

  test('PREUVE : un appel refusé compte quand même et reste enregistré', async () => {
    const id = await todayId();
    for (let i = 0; i < 30; i++) assert.equal((await daily(ALICE)).status, 'ok');
    assert.deepEqual(await daily(ALICE), { status: 'too_fast' });
    assert.deepEqual(await next(ALICE, id), { status: 'too_fast' });
    assert.deepEqual(await answer(ALICE, 1, { choice: 0 }, id), { status: 'too_fast' });
    assert.equal(await traces(), 33);

    // Les 30 appels acceptés vieillissent, mais 30 refus récents bloquent encore.
    for (let i = 0; i < 27; i++) await daily(ALICE);
    await db.exec(`update public.rate_events set created_at = created_at - interval '2 minutes'
      where id in (select id from public.rate_events order by id limit 30)`);
    assert.equal((await daily(ALICE)).status, 'too_fast');
    assert.equal((await daily(BOB)).status, 'ok'); // Bob n'est pas pénalisé
  });

  test('test du test : avec une erreur au lieu d’un refus, la trace serait annulée', async () => {
    await db.exec(functionSource('arena_call_allowed', 'end $$;')
      .replace('return recent <= 30;', `if recent > 30 then raise exception 'trop vite'; end if; return true;`));
    for (let i = 0; i < 30; i++) await daily(ALICE);
    await assert.rejects(daily(ALICE), /trop vite/);
    assert.equal(await traces(), 30);
  });

  test('les réponses incorrectes ou refusées sont comptées aussi', async () => {
    await answer(ALICE, 1, { choice: 9 });
    await next(ALICE, BOB);
    assert.equal(await traces(), 2);
  });
});

describe('XP et série communs', () => {
  test('sans-faute au quiz : 30 XP, plus les 5 XP de la connexion du jour', async () => {
    await addQuestions(5);
    await play(ALICE, 5);
    assert.equal(await gameXp(ALICE), 30);
    const s = await stats(ALICE);
    assert.deepEqual([s.xp, s.level, s.current_streak], [35, 1, 1]);
  });

  test('sans-faute à un autre jeu : 30 XP aussi, et la même série', async () => {
    await addTestGame();
    await call(ALICE, 'checkin()');
    for (let i = 1; i <= 4; i++) {
      await next(ALICE);
      await answer(ALICE, i, { n: 1 });
    }
    const s = await stats(ALICE);
    assert.deepEqual([await gameXp(ALICE), s.xp, s.current_streak], [30, 35, 1]);
  });

  test('PLAFOND : jamais plus de 30 XP de défi par jour, même avec plusieurs jeux', async () => {
    await db.exec(`insert into public.arena_daily_xp (user_id, day, xp) values ('${ALICE}', ${TODAY}, 22)`);
    await addQuestions(5);
    await play(ALICE, 5);
    assert.equal(await gameXp(ALICE), 8);
    assert.equal((await daily(ALICE)).xp, 8); // le bilan annonce l'XP vraiment reçu
    await assert.rejects(db.exec('update public.arena_daily_xp set xp = 31'), /check constraint/);
  });
});

describe('Fichier SQL 08 et parties déjà jouées', () => {
  // Une base arrêtée au fichier 07, avec des parties faites dans l'ancien quiz.
  async function legacyDatabase() {
    await db.close();
    db = await createDatabase(files.filter((name) => name < '08'));
    await addQuestions(10);
    const oldNext = (user) => call(user, 'next_quiz_question()');
    const oldAnswer = (user, position, choice) => call(user, `answer_quiz(${TODAY}, ${position}, ${choice})`);
    for (let i = 1; i <= 5; i++) { // Alice : partie finie, 3 bonnes réponses
      const q = await oldNext(ALICE);
      const good = q.choices.findIndex((text) => text.startsWith('JUSTE'));
      await oldAnswer(ALICE, i, i <= 3 ? good : (good + 1) % 4);
    }
    const q = await oldNext(BOB); // Bob : arrêté au milieu de la partie
    await oldAnswer(BOB, 1, q.choices.findIndex((text) => text.startsWith('JUSTE')));
    await oldNext(BOB);
  }
  const photo = async () => JSON.stringify([
    await rows('select * from public.daily_questions order by position'),
    await rows('select * from public.quiz_answers order by user_id, position'),
    await rows('select * from public.quiz_questions order by question')]);

  test('les parties sont copiées, l’ancien quiz reste intact et l’XP n’est pas redonné', async () => {
    await legacyDatabase();
    const before = await photo();
    const results = await db.exec(readSql(SQL_08));
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(8).fill('OK'));
    assert.deepEqual(results.find((r) => r.fields[0]?.name === 'incoherences').rows, [{ incoherences: 0 }]);
    assert.equal(await photo(), before);

    const alice = await daily(ALICE);
    assert.deepEqual([alice.finished, alice.correct, alice.xp, alice.answered], [true, 3, 15, 5]);
    assert.ok(alice.score >= 501 && alice.score <= 600);
    assert.match(alice.results[0].your_answer, /JUSTE/);
    assert.equal((await next(ALICE)).status, 'finished'); // pas de deuxième partie grâce au nouveau moteur
    assert.deepEqual([await gameXp(ALICE), (await stats(ALICE)).xp], [15, 20]);
  });

  test('une partie en cours continue là où elle en était', async () => {
    await legacyDatabase();
    await db.exec(readSql(SQL_08));
    const r = await next(BOB);
    assert.deepEqual([r.status, r.position], ['round', 2]);
    await answer(BOB, 2, right(r));
    for (let i = 3; i <= 5; i++) await answer(BOB, i, right(await next(BOB)));
    assert.deepEqual([await gameXp(BOB), (await daily(BOB)).correct], [30, 5]);
  });

  test('relancer le fichier ne copie rien deux fois et garde les parties faites depuis', async () => {
    await legacyDatabase();
    await db.exec(readSql(SQL_08));
    const r = await next(BOB);
    await answer(BOB, 2, right(r));
    const dump = async () => JSON.stringify([
      await rows('select * from public.arena_attempts order by user_id'),
      await rows('select * from public.arena_answers order by attempt_id, position'),
      await rows('select * from public.arena_daily_xp order by user_id'),
      await rows('select * from public.arena_rounds order by position'), await stats(ALICE), await stats(BOB)]);
    const before = await dump();
    const results = await db.exec(readSql(SQL_08));
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(8).fill('OK'));
    assert.equal(await dump(), before);
  });
});

describe('Le contrôle « incohérences » du fichier 08', () => {
  test('test du test : une réponse mal notée est bien repérée', async () => {
    await addQuestions(5);
    await play(ALICE, 3);
    await db.exec('update public.arena_answers set is_correct = false where position = 1');
    const results = await db.exec(readSql(SQL_08));
    assert.deepEqual(results.find((r) => r.fields[0]?.name === 'incoherences').rows, [{ incoherences: 1 }]);
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), [...Array(7).fill('OK'), 'PROBLÈME']);
  });
});

describe('Outils réservés à l’utilisateur', () => {
  const REPLAY = readFileSync(new URL('../dev/rejouer_le_defi_du_jour.sql', import.meta.url), 'utf8');
  const replay = async (username) => (await db.exec(REPLAY.replace("'TON_PSEUDO'", `'${username}'`))).at(-1).rows[0];

  test('rejouer : efface la partie du jour d’un seul pseudo, et rien d’autre', async () => {
    await addQuestions(10);
    await db.exec(`insert into public.arena_challenges (day, format) values (${TODAY} - 1, 'quiz');
      insert into public.arena_attempts (user_id, challenge_id) select '${ALICE}', id from public.arena_challenges;
      insert into public.arena_daily_xp values ('${ALICE}', ${TODAY} - 1, 10);`);
    await play(ALICE, 5);
    await play(BOB, 4);
    const [{ username }] = await rows(`select username from public.profiles where id = '${ALICE}'`);
    const others = async () => JSON.stringify([await daily(BOB), await stats(ALICE), await stats(BOB),
      await rows(`select * from public.arena_attempts where user_id = '${BOB}'`),
      await rows(`select * from public.arena_daily_xp where day < ${TODAY} or user_id = '${BOB}' order by user_id, day`),
      await rows(`select t.* from public.arena_attempts t join public.arena_challenges c on c.id = t.challenge_id where c.day < ${TODAY}`)]);
    const before = await others();

    const nothing = { compte_trouve: 0, parties_effacees: 0, compteurs_effaces: 0 };
    assert.deepEqual((await db.exec(REPLAY)).at(-1).rows[0], nothing); // pseudo oublié
    assert.equal((await daily(ALICE)).finished, true);

    assert.deepEqual(await replay(username), { compte_trouve: 1, parties_effacees: 1, compteurs_effaces: 1 });
    assert.equal(await others(), before);
    assert.equal((await daily(ALICE)).started, false);
    await play(ALICE, 5);
    assert.equal((await daily(ALICE)).xp, 30);
  });

  test('corrections du paquet 1 : trois textes changés, aucune question validée', async () => {
    const content = (name) => readFileSync(new URL(`../content/${name}`, import.meta.url), 'utf8');
    // L'ancienne version, telle qu'elle est déjà dans la vraie base.
    await db.exec(content('quiz_brouillons_01.sql')
      .replace("'Hwang Dong-hyuk'", "'Hwang Dong-hyeok'")
      .replace("'Alexandre Astier est l’un des créateurs de la série.'", "'La série compte 458 épisodes.'")
      .replace("'Ce film de science-fiction est sorti en 1968.'", "'Ancienne explication.'"));
    await db.exec("update public.quiz_questions set status = 'validée' where question like '%Squid Game%'");
    const result = (await db.exec(content('quiz_corrections_01.sql'))).at(-1).rows;
    assert.deepEqual(result.map((q) => [q.correct_answer, q.explanation, q.status]).sort(), [
      ['Arthur C. Clarke', 'Ce film de science-fiction est sorti en 1968.', 'brouillon'],
      ['Hwang Dong-hyuk', 'La série a été diffusée sur Netflix de 2021 à 2025.', 'brouillon'],
      ['M6', 'Alexandre Astier est l’un des créateurs de la série.', 'brouillon']]);
    assert.equal((await rows('select * from public.quiz_questions')).length, 35);
  });
});
