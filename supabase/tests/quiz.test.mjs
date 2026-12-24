// Tests de sécurité de l'ancien quiz du jour (fichier SQL 07).
// Le fichier 08 l'a remplacé : ces tests s'arrêtent donc au fichier 07.
// Le moteur actuel est testé dans arena.test.mjs.
// Lancer avec : npm run test:db
//
// Même principe que discussions.test.mjs : une base temporaire en mémoire, les
// vrais fichiers SQL, et des demandes faites comme par un tricheur sans l'app.

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

const MIGRATIONS = new URL('../migrations/', import.meta.url);
const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql') && name < '08').sort();
const readSql = (name) => readFileSync(new URL(name, MIGRATIONS), 'utf8');

const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const ADMIN = '33333333-3333-3333-3333-333333333333';
const APP_FUNCTIONS = ['list_themes()', 'quiz_status()', 'next_quiz_question()'];
const TABLES = ['themes', 'quiz_questions', 'daily_questions', 'quiz_answers'];
const DENIED = /permission denied/;

let db;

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
const status = (user) => call(user, 'quiz_status()');
const next = (user) => call(user, 'next_quiz_question()');
const answer = (user, position, choice, day = 'today_utc') =>
  call(user, `answer_quiz(${day === 'today_utc' ? "(now() at time zone 'utc')::date" : `'${day}'`}, ${position}, ${choice})`);
const stats = async (user) => (await rows(`select * from public.user_stats where user_id = '${user}'`))[0];
const quizXp = async (user) =>
  Number((await rows(`select coalesce(sum(amount), 0) as n from public.xp_events where user_id = '${user}' and reason = 'daily_quiz'`))[0].n);
const wait = (user, seconds) =>
  db.exec(`update public.quiz_answers set served_at = served_at - interval '${seconds} seconds'
           where user_id = '${user}' and answered_at is null`);
const resetCalls = () => db.exec('delete from public.rate_events');

// Des questions de test. Les textes disent eux-mêmes lesquels sont justes.
async function addQuestions(count, { validate = true, prefix = 'Q' } = {}) {
  await db.exec(`insert into public.quiz_questions
    (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
    select '${prefix}' || n || ' : question de test ?', 'JUSTE ' || n, 'faux A' || n, 'faux B' || n, 'faux C' || n,
           'EXPLICATION ' || n, 'https://exemple.test/' || n from generate_series(1, ${count}) n`);
  if (validate) await db.exec(`update public.quiz_questions set status = 'validée' where question like '${prefix}%'`);
}

const right = (q) => q.choices.findIndex((text) => text.startsWith('JUSTE'));
const wrong = (q) => q.choices.findIndex((text) => text.startsWith('faux'));

async function play(user, goodAnswers) {
  for (let i = 1; i <= 5; i++) {
    const q = await next(user);
    await answer(user, i, i <= goodAnswers ? right(q) : wrong(q));
  }
}

// La règle la plus importante, écrite une fois pour pouvoir être testée elle-même.
// Les quatre choix contiennent forcément la bonne réponse : ce qui ne doit jamais
// sortir, c'est l'indication de LAQUELLE est la bonne.
async function assertNoAnswerLeak(user) {
  const before = await status(user);
  assert.deepEqual(before.results, [], 'le résumé dévoile une question');
  assert.doesNotMatch(JSON.stringify(before), /JUSTE|EXPLICATION|exemple\.test/, 'le résumé dévoile la réponse');

  const q = await next(user);
  assert.deepEqual(Object.keys(q).sort(),
    ['choices', 'day', 'position', 'question', 'seconds_left', 'seconds_total', 'status', 'total'],
    'la question contient un champ imprévu');
  assert.equal(q.choices.length, 4);
  assert.doesNotMatch(JSON.stringify(q), /EXPLICATION|exemple\.test/, 'la question dévoile l’explication ou la source');

  const during = await status(user); // question reçue, pas encore répondue
  assert.deepEqual(during.results, [], 'le résumé dévoile la question en cours');
  assert.doesNotMatch(JSON.stringify(during), /JUSTE|EXPLICATION/, 'le résumé dévoile la question en cours');
  return q;
}

const model = await createDatabase();
beforeEach(async () => {
  db = await model.clone();
});
afterEach(() => db.close());

describe('Bonnes réponses secrètes', () => {
  beforeEach(() => addQuestions(5));

  test('PREUVE : aucun moyen de connaître la bonne réponse avant d’avoir répondu', async () => {
    const q = await assertNoAnswerLeak(ALICE);
    // Une question pas encore reçue ne donne rien non plus.
    assert.deepEqual(await answer(ALICE, 2, 0), { status: 'not_served' });
    // Un choix impossible ne donne rien.
    assert.deepEqual(await answer(ALICE, 1, 9), { status: 'invalid' });
    assert.deepEqual(await answer(ALICE, 1, -1), { status: 'invalid' });
    // Lire les tables directement est interdit, même pour un administrateur.
    for (const user of [ALICE, ADMIN, null]) {
      for (const table of TABLES) await assert.rejects(as(user, `select * from public.${table}`), DENIED);
      await assert.rejects(as(user, 'select choice_order from public.quiz_answers'), DENIED);
      await assert.rejects(as(user, 'select correct_answer from public.quiz_questions'), DENIED);
    }
    // Après la réponse, et seulement là, la solution arrive.
    const result = await answer(ALICE, 1, wrong(q));
    assert.equal(result.correct_choice, right(q));
    assert.match(result.explanation, /EXPLICATION/);
    assert.equal((await status(ALICE)).results.length, 1);
    // La réponse d'Alice n'ouvre rien à Bob.
    await assertNoAnswerLeak(BOB);
  });

  test('test du test : si le résumé oublie sa condition, la preuve échoue', async () => {
    const source = readSql('07_quiz_du_jour.sql');
    const start = source.indexOf('create or replace function public.quiz_summary');
    const broken = source.slice(start, source.indexOf('$$;', start) + 3).replace(' and a.answered_at is not null', '');
    await db.exec(broken);
    await assert.rejects(assertNoAnswerLeak(ALICE), /question en cours/);
  });

  test('test du test : si la question contient la place de la bonne réponse, la preuve échoue', async () => {
    const source = readSql('07_quiz_du_jour.sql');
    const start = source.indexOf('create or replace function public.next_quiz_question');
    await db.exec(source.slice(start, source.indexOf('end $$;', start) + 7)
      .replace(`'seconds_total', 20,`, `'seconds_total', 20, 'order', current_answer.choice_order,`));
    await assert.rejects(assertNoAnswerLeak(ALICE), /champ imprévu/);
  });

  test('on ne peut rien écrire dans les tables', async () => {
    await next(ALICE);
    for (const user of [ALICE, ADMIN, null]) {
      await assert.rejects(as(user, `update public.quiz_questions set status = 'validée'`), DENIED);
      await assert.rejects(as(user, `update public.quiz_answers set is_correct = true, answered_at = now()`), DENIED);
      await assert.rejects(as(user, `delete from public.quiz_answers`), DENIED);
      await assert.rejects(as(user, `insert into public.quiz_answers (user_id, day, position, question_id, choice_order)
        select '${ALICE}', current_date, 2, gen_random_uuid(), '{0,1,2,3}'`), DENIED);
    }
  });

  test('un visiteur non connecté ne reçoit rien', async () => {
    for (const fn of [...APP_FUNCTIONS, 'answer_quiz(current_date, 1, 0)']) {
      await assert.rejects(call(null, fn), DENIED);
    }
  });

  test('les fonctions internes sont interdites à l’app', async () => {
    for (const fn of [`award_xp('${ALICE}', 1000, 'triche')`, `quiz_summary('${BOB}', current_date)`,
      `quiz_call_allowed('${BOB}')`, 'ensure_daily_quiz(current_date)', `close_expired_quiz_answers('${BOB}')`]) {
      await assert.rejects(call(ALICE, fn), DENIED);
    }
    await assert.rejects(as(ALICE, `update public.user_stats set xp = 9999`), DENIED);
    await assert.rejects(as(ALICE, `insert into public.xp_events (user_id, amount, reason) values ('${ALICE}', 9, 'x')`), DENIED);
  });
});

describe('Mélange des réponses', () => {
  test('l’ordre est tiré au sort pour chaque joueur, et la bonne réponse prend toutes les places', async () => {
    await addQuestions(5);
    const orders = new Set();
    const places = new Set();
    for (let i = 0; i < 30; i++) {
      const user = `444444${String(i).padStart(2, '0')}-0000-0000-0000-000000000000`;
      await db.exec(`insert into auth.users (id) values ('${user}')`);
      const q = await next(user);
      orders.add(q.choices.join('|'));
      places.add(right(q));
      assert.equal(new Set(q.choices).size, 4);
    }
    assert.ok(orders.size > 8, `seulement ${orders.size} ordres différents`);
    assert.deepEqual([...places].sort(), [0, 1, 2, 3]);
  });
});

describe('Chronomètre', () => {
  beforeEach(() => addQuestions(5));

  test('redemander la même question ne relance pas le chronomètre et garde le même ordre', async () => {
    const first = await next(ALICE);
    assert.ok(first.seconds_left > 19 && first.seconds_left <= 20);
    await wait(ALICE, 12);
    const again = await next(ALICE);
    assert.deepEqual([again.position, again.question, again.choices], [first.position, first.question, first.choices]);
    assert.ok(again.seconds_left <= 8 && again.seconds_left > 6, `reste ${again.seconds_left}`);
    await wait(ALICE, 11); // 23 s depuis la PREMIÈRE livraison
    const late = await answer(ALICE, 1, right(first));
    assert.deepEqual([late.is_correct, late.is_late, late.xp_gained], [false, true, 0]);
  });

  test('la marge de 2 secondes pour le réseau est acceptée', async () => {
    const q = await next(ALICE);
    await wait(ALICE, 21);
    assert.equal((await answer(ALICE, 1, right(q))).is_correct, true);
  });

  test('app fermée : la question est perdue et la partie reprend à la suivante', async () => {
    const first = await next(ALICE);
    await wait(ALICE, 60);
    const after = await next(ALICE);
    assert.equal(after.position, 2);
    assert.notEqual(after.question, first.question);
    const summary = await status(ALICE);
    assert.deepEqual([summary.answered, summary.score, summary.results[0].your_answer], [1, 0, null]);
    assert.equal((await answer(ALICE, 1, right(first))).status, 'already_answered');
  });

  test('temps écoulé dans l’app : une réponse vide est fausse et définitive', async () => {
    const q = await next(ALICE);
    const empty = await answer(ALICE, 1, null);
    assert.deepEqual([empty.is_correct, empty.is_late], [false, true]);
    assert.equal((await answer(ALICE, 1, right(q))).is_correct, false);
    assert.equal(await quizXp(ALICE), 0);
  });
});

describe('Un seul essai', () => {
  beforeEach(() => addQuestions(12));

  test('la première réponse est définitive et l’XP n’est donné qu’une fois', async () => {
    const q = await next(ALICE);
    assert.equal((await answer(ALICE, 1, right(q))).xp_gained, 5);
    const again = await answer(ALICE, 1, right(q));
    assert.deepEqual([again.status, again.xp_gained], ['already_answered', 0]);
    assert.equal(await quizXp(ALICE), 5);

    const second = await next(ALICE);
    await answer(ALICE, 2, wrong(second));
    assert.equal((await answer(ALICE, 2, right(second))).is_correct, false);
    assert.equal(await quizXp(ALICE), 5);
  });

  test('impossible de rejouer le même jour', async () => {
    await play(ALICE, 3);
    const end = await next(ALICE);
    assert.deepEqual([end.status, end.score, end.xp, end.finished], ['finished', 3, 15, true]);
    assert.equal((await rows('select 1 from public.quiz_answers')).length, 5);
    assert.equal(await quizXp(ALICE), 15);
  });

  test('le lendemain, un nouveau quiz avec d’autres questions', async () => {
    await play(ALICE, 0);
    const old = (await rows('select question_id from public.daily_questions')).map((r) => r.question_id);
    await db.exec(`update public.daily_questions set day = day - 1; update public.quiz_answers set day = day - 1`);
    await resetCalls();
    assert.equal((await next(ALICE)).position, 1);
    const fresh = await rows(`select question_id from public.daily_questions where day = (now() at time zone 'utc')::date`);
    assert.equal(fresh.length, 5);
    assert.ok(fresh.every((r) => !old.includes(r.question_id)));
  });

  test('tout le monde a les mêmes questions, et la partie de Bob ne dépend pas d’Alice', async () => {
    const a = [];
    const b = [];
    for (let i = 1; i <= 5; i++) {
      a.push((await next(ALICE)).question);
      await answer(ALICE, i, 0);
      b.push((await next(BOB)).question);
      await answer(BOB, i, 0);
    }
    assert.deepEqual(a, b);
    assert.equal(new Set(a).size, 5);
  });
});

describe('Limite d’appels', () => {
  beforeEach(() => addQuestions(5));
  const traces = async () => (await rows(`select 1 from public.rate_events where user_id = '${ALICE}' and kind = 'quiz'`)).length;

  test('PREUVE : un appel refusé compte quand même et reste enregistré', async () => {
    for (let i = 0; i < 30; i++) assert.equal((await status(ALICE)).status, 'ok');
    assert.equal(await traces(), 30);

    // Les refus sont enregistrés pour de bon, après la fin de chaque appel.
    assert.deepEqual(await status(ALICE), { status: 'too_fast' });
    assert.deepEqual(await next(ALICE), { status: 'too_fast' });
    assert.deepEqual(await answer(ALICE, 1, 0), { status: 'too_fast' });
    assert.equal(await traces(), 33);

    // Les 30 appels acceptés vieillissent, mais 30 refus récents bloquent encore.
    for (let i = 0; i < 27; i++) await status(ALICE);
    await db.exec(`update public.rate_events set created_at = created_at - interval '2 minutes'
      where id in (select id from public.rate_events order by id limit 30)`);
    assert.equal((await status(ALICE)).status, 'too_fast');

    assert.equal((await status(BOB)).status, 'ok'); // Bob n'est pas pénalisé
    await db.exec(`update public.rate_events set created_at = created_at - interval '2 minutes'`);
    assert.equal((await status(ALICE)).status, 'ok');
  });

  test('test du test : avec une erreur au lieu d’un refus, la trace serait annulée', async () => {
    const source = readSql('07_quiz_du_jour.sql');
    const start = source.indexOf('create or replace function public.quiz_call_allowed');
    await db.exec(source.slice(start, source.indexOf('end $$;', start) + 7)
      .replace('return recent <= 30;', `if recent > 30 then raise exception 'trop vite'; end if; return true;`));
    for (let i = 0; i < 30; i++) await status(ALICE);
    await assert.rejects(status(ALICE), /trop vite/);
    assert.equal(await traces(), 30); // le 31e appel a disparu : c'est ce qu'on évite
  });

  test('les réponses incorrectes ou refusées sont comptées aussi', async () => {
    await answer(ALICE, 1, 9);
    await answer(ALICE, 4, 1);
    assert.equal(await traces(), 2);
  });
});

describe('XP et série', () => {
  beforeEach(() => addQuestions(5));

  test('sans-faute : 30 XP, en plus des 5 XP de la connexion du jour', async () => {
    await play(ALICE, 5);
    assert.equal(await quizXp(ALICE), 30);
    const s = await stats(ALICE);
    assert.deepEqual([s.xp, s.level, s.current_streak], [35, 1, 1]);
    assert.equal((await status(ALICE)).xp, 30); // le résumé affiche le même total
  });

  test('jouer et se connecter le même jour ne comptent qu’une fois dans la série', async () => {
    await call(ALICE, 'checkin()');
    await play(ALICE, 0);
    const s = await stats(ALICE);
    assert.deepEqual([s.xp, s.current_streak], [5, 1]);
  });

  test('le niveau suit la même règle que la connexion quotidienne', async () => {
    await db.exec(`update public.user_stats set xp = 90 where user_id = '${ALICE}'`);
    await play(ALICE, 2);
    const s = await stats(ALICE);
    assert.deepEqual([s.xp, s.level], [105, 2]);
  });
});

describe('Banque de questions', () => {
  const statuses = async () => (await rows('select distinct status from public.quiz_questions')).map((r) => r.status);

  test('un brouillon ne sort jamais, même s’il n’y a que ça', async () => {
    await addQuestions(20, { validate: false });
    assert.deepEqual(await next(ALICE), { status: 'no_quiz' });
    await addQuestions(4, { prefix: 'V' });
    assert.deepEqual(await status(ALICE), { status: 'no_quiz' }); // 4 validées ne suffisent pas
    await addQuestions(1, { prefix: 'W' });
    assert.equal((await status(ALICE)).status, 'ok');
    const drawn = await rows('select q.question from public.daily_questions d join public.quiz_questions q on q.id = d.question_id');
    assert.ok(drawn.every((r) => /^[VW]/.test(r.question)));
  });

  test('une question ajoutée comme « validée » redevient un brouillon', async () => {
    await db.exec(`insert into public.quiz_questions (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url, status)
      values ('Une question de test ?', 'a', 'b', 'c', 'd', 'e', 'https://exemple.test', 'validée')`);
    assert.deepEqual(await statuses(), ['brouillon']);
  });

  test('impossible de valider sans source ou sans explication', async () => {
    await addQuestions(1, { validate: false });
    await assert.rejects(db.exec(`update public.quiz_questions set source_url = null, status = 'validée'`), /validated_check/);
    await assert.rejects(db.exec(`update public.quiz_questions set explanation = null, status = 'validée'`), /validated_check/);
  });

  test('modifier une question validée la remet en brouillon ; la ranger dans un thème, non', async () => {
    await addQuestions(1);
    await db.exec(`insert into public.themes (name, family, type, visibility) values ('T', 'F', 'x', 'officiel');
      update public.quiz_questions set theme_id = (select id from public.themes)`);
    assert.deepEqual(await statuses(), ['validée']);
    await db.exec(`update public.quiz_questions set correct_answer = 'autre'`);
    assert.deepEqual(await statuses(), ['brouillon']);
    assert.equal((await rows('select validated_at from public.quiz_questions'))[0].validated_at, null);
  });

  test('deux réponses identiques ou une question en double sont refusées', async () => {
    await addQuestions(1, { validate: false });
    await assert.rejects(db.exec(`update public.quiz_questions set wrong_answer_2 = ' juste 1 '`), /choices_check/);
    await assert.rejects(addQuestions(1), /text_key/);
  });

  test('pas de répétition avant 30 jours', async () => {
    await addQuestions(5);
    await status(ALICE);
    await db.exec(`update public.daily_questions set day = day - 29`);
    assert.equal((await status(ALICE)).status, 'no_quiz');
    await db.exec(`update public.daily_questions set day = day - 1`);
    assert.equal((await status(ALICE)).status, 'ok');
  });

  test('une question retirée ou d’un thème privé ne sort pas', async () => {
    await addQuestions(5);
    await db.exec(`update public.quiz_questions set status = 'retirée' where question like 'Q1 %'`);
    assert.equal((await status(ALICE)).status, 'no_quiz');
    await addQuestions(1, { prefix: 'P' });
    await db.exec(`insert into public.themes (name, family, type, visibility, owner_id, is_active) values ('T', 'F', 'x', 'prive', '${BOB}', true);
      update public.quiz_questions set theme_id = (select id from public.themes) where question like 'P%'`);
    assert.equal((await status(ALICE)).status, 'no_quiz');
  });

  test('colonnes prévues pour la suite : jeu, langue, format, thème', async () => {
    await addQuestions(1);
    const [q] = await rows('select game_type, locale, format, theme_id from public.quiz_questions');
    assert.deepEqual(q, { game_type: 'quiz', locale: 'fr', format: 'choix_multiple', theme_id: null });
  });
});

describe('Thèmes', () => {
  test('le fichier 07 ne crée aucun thème et aucune question', async () => {
    assert.equal((await rows('select 1 from public.themes')).length, 0);
    assert.equal((await rows('select 1 from public.quiz_questions')).length, 0);
  });

  test('on ne reçoit que les thèmes actifs et visibles', async () => {
    await db.exec(`insert into public.themes (name, family, type, visibility, owner_id, is_active) values
      ('officiel', 'F', 'x', 'officiel', null, true), ('officiel éteint', 'F', 'x', 'officiel', null, false),
      ('public de Bob', 'F', 'x', 'public', '${BOB}', true), ('privé de Bob', 'F', 'x', 'prive', '${BOB}', true),
      ('privé d’Alice', 'F', 'x', 'prive', '${ALICE}', true), ('privé éteint', 'F', 'x', 'prive', '${ALICE}', false)`);
    const names = async (user) => (await as(user, 'select * from public.list_themes()')).map((t) => t.name).sort();
    assert.deepEqual(await names(ALICE), ['officiel', 'privé d’Alice', 'public de Bob']);
    assert.deepEqual(await names(BOB), ['officiel', 'privé de Bob', 'public de Bob']);
    assert.ok(!('owner_id' in (await as(ALICE, 'select * from public.list_themes()'))[0]));

    await as(BOB, `insert into public.blocks (blocker_id, blocked_id) values ('${BOB}', '${ALICE}')`);
    assert.deepEqual(await names(ALICE), ['officiel', 'privé d’Alice']);
  });
});

describe('Brouillons', () => {
  const CONTENT = new URL('../content/', import.meta.url);
  const drafts = readdirSync(CONTENT).filter((name) => name.endsWith('.sql')).sort();

  test('les 35 questions arrivent en brouillon, complètes, avec leur source', async () => {
    const quizDrafts = drafts.filter((name) => name.startsWith('quiz_'));
    for (const name of quizDrafts) await db.exec(readFileSync(new URL(name, CONTENT), 'utf8'));
    for (const name of quizDrafts) await db.exec(readFileSync(new URL(name, CONTENT), 'utf8')); // relancé : aucun doublon
    const questions = await rows('select * from public.quiz_questions');
    assert.equal(questions.length, 35);
    for (const q of questions) {
      assert.equal(q.status, 'brouillon');
      assert.match(q.source_url, /^https:\/\//);
      assert.ok(q.explanation);
      assert.ok(!q.question.includes(q.correct_answer), `réponse dans la question : ${q.question}`);
    }
    assert.equal((await status(ALICE)).status, 'no_quiz'); // rien n'est jouable sans relecture
  });

  test('aucun fichier du projet ne valide une question', () => {
    for (const name of drafts) {
      const sql = readFileSync(new URL(name, CONTENT), 'utf8').replace(/--.*/g, '');
      // Corriger un texte est permis (la question redevient brouillon), toucher au statut jamais.
      for (const [, changes] of sql.matchAll(/\bupdate\b([\s\S]*?)(?:\bwhere\b|;)/gi)) assert.doesNotMatch(changes, /status/i);
      assert.doesNotMatch(sql, /set\s+status|trigger/i);
    }
    for (const name of readdirSync(MIGRATIONS)) assert.doesNotMatch(readSql(name), /set\s+status\s*=\s*'validée'/i);
  });
});

describe('Fichier SQL 07', () => {
  test('il passe deux fois, garde les données et affiche six OK', async () => {
    await addQuestions(5);
    await play(ALICE, 5);
    const results = await db.exec(readSql('07_quiz_du_jour.sql'));
    assert.deepEqual(results.at(-1).rows.map((row) => row.resultat), Array(6).fill('OK'));
    assert.equal((await rows('select 1 from public.quiz_answers')).length, 5);
    assert.equal(await quizXp(ALICE), 30);
    assert.equal((await status(ALICE)).score, 5);
  });
});
