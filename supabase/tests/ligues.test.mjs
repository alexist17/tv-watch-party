// Tests des corrections du compte (09ia) et des ligues (09j).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { filesBefore } from './migrations.mjs';

const read = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
const SQL_09IA = read('09ia_corrections_compte.sql');
const SQL_09J = read('09j_ligues.sql');
const id = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const [ALICE, BOB, CARLA, DAVID, EVE] = [1, 2, 3, 4, 5].map(id);
const DENIED = /permission denied/;

const model = new PGlite();
await model.exec(`
  create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
  create schema auth authorization supabase_auth_admin;
  create table auth.users (id uuid primary key, created_at timestamptz default now());
  alter table auth.users owner to supabase_auth_admin;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
for (const name of filesBefore('09ia')) await model.exec(read(name));
await model.exec(`insert into auth.users (id) select ('0000' || lpad(n::text, 4, '0') || '-1111-4111-8111-111111111111')::uuid from generate_series(1, 25) n;
  update public.profiles set username = 'joueuse' || ltrim(substr(id::text, 1, 8), '0');
  update public.profiles set avatar_url = 'https://exemple.test/a.png' where id = '${ALICE}'`);
const first09ia = await model.exec(SQL_09IA);
const first09j = await model.exec(SQL_09J);
let db;
beforeEach(async () => {
  db = await model.clone();
});
afterEach(() => db.close());

async function as(user, sql, role = 'authenticated') {
  await db.exec(`select set_config('app.uid', '${user ?? ''}', false); set role ${role}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec(`reset role; select set_config('app.uid', '', false)`);
  }
}
const rows = async (sql) => (await db.query(sql)).rows;
const call = async (user, sql) => (await as(user, `select public.${sql} as r`))[0].r;
const quote = (text) => (text === null ? 'null' : `'${text.replaceAll("'", "''")}'`);
const today = async (shift = 0) => (await rows(`select (public.arena_day() + (${shift}))::text as d`))[0].d;
const calm = () => db.exec('delete from public.rate_events');

// Un défi terminé par ces joueurs, "shift" jours avant ou après aujourd'hui.
// [joueur, score, temps, terminé]
async function play(shift, games) {
  await db.exec(`insert into public.arena_challenges (day, format) values (public.arena_day() + (${shift}), 'quiz') on conflict do nothing`);
  const [{ c }] = await rows(`select id as c from public.arena_challenges where day = public.arena_day() + (${shift})`);
  for (const [user, score, time = 50000, done = true] of games) {
    await db.exec(`insert into public.arena_attempts (user_id, challenge_id, score, time_ms, finished_at)
      values ('${user}', '${c}', ${score}, ${time}, ${done ? 'now()' : 'null'})`);
  }
  return c;
}
async function league(members, daysAgo = 0) {
  const { league_id: created } = await call(members[0], `league_create('Les cinéphiles')`);
  if (members.length > 1) {
    const { code } = await call(members[0], `league_invite('${created}')`);
    for (const member of members.slice(1)) assert.equal((await call(member, `league_join('${code}')`)).status, 'ok');
  }
  if (daysAgo) {
    await db.exec(`update public.league_seasons set starts_on = starts_on - ${daysAgo}, ends_on = ends_on - ${daysAgo}, closed_through = closed_through - ${daysAgo};
      update public.league_members set joined_on = joined_on - ${daysAgo}`);
  }
  await calm();
  return created;
}
const table = (home) => home.standings.map((line) => [line.name, line.rank, line.points]);

test('09ia et 09j : tous les contrôles affichent OK, même relancés', async () => {
  for (const [sql, first, count] of [[SQL_09IA, first09ia, 4], [SQL_09J, first09j, 8]]) {
    for (const result of [first, await db.exec(sql)]) {
      assert.equal(result.at(-1).rows.length, count);
      assert.deepEqual(result.at(-1).rows.filter((row) => row.resultat !== 'OK'), []);
    }
  }
});

test('avatar : le lien d’avant est effacé, un lien est refusé, notre liste marche', async () => {
  const set = (value) => as(ALICE, `update public.profiles set avatar_url = '${value}' where id = '${ALICE}'`);
  assert.equal((await rows(`select avatar_url from public.profiles where id = '${ALICE}'`))[0].avatar_url, null);
  for (const value of ['https://pirate.test/x.png', '//x', 'renard']) await assert.rejects(set(value), /profiles_avatar_fkey/);
  await assert.rejects(as(ALICE, `insert into public.avatars values ('pirate')`), DENIED);
  await db.exec(`insert into public.avatars values ('renard')`);
  await set('renard');
  await assert.rejects(as(ALICE, `update public.profiles set bio = repeat('x', 301) where id = '${ALICE}'`), /profiles_bio_check/);
});

test('pseudos : changement, majuscules seules et suppression, après la correction', async () => {
  const kept = async () => (await rows('select username from public.username_history order by 1')).map((row) => row.username);
  await call(ALICE, `set_username('JOUEUSE1')`);
  assert.deepEqual(await kept(), []);
  await call(BOB, `set_username('Zorro')`);
  assert.deepEqual(await kept(), ['joueuse2']);
  await db.exec(`set role supabase_auth_admin; delete from auth.users where id = '${BOB}'; reset role`);
  assert.deepEqual(await kept(), ['joueuse2', 'zorro']);
});

test('le jour suit Paris, et la connexion quotidienne aussi', async () => {
  const day = async (at) => (await rows(`select public.arena_day('${at}')::text as d`))[0].d;
  assert.equal(await day('2027-01-10 22:59:59+00'), '2027-01-10');
  assert.equal(await day('2027-01-10 23:00:00+00'), '2027-01-11');
  assert.equal(await day('2027-07-10 22:00:00+00'), '2027-07-11');
  assert.equal(await day('2027-03-28 21:59:00+00'), '2027-03-28'); // jour du passage à l'heure d'été
  assert.equal((await rows(`select public.arena_day('2027-01-10 23:30+00', 'America/New_York')::text as d`))[0].d, '2027-01-10');
  assert.equal((await call(ALICE, 'checkin()')).streak, 1);
  assert.equal((await call(ALICE, 'checkin()')).already_checked_in, true);
  await db.exec(`update public.user_stats set last_active_date = last_active_date - 1`);
  assert.equal((await call(ALICE, 'checkin()')).streak, 2);
});

test('l’app ne lit et n’écrit aucune table, et n’appelle aucune fonction interne', async () => {
  const mine = await league([ALICE, BOB]);
  for (const name of ['leagues', 'league_members', 'league_invites', 'league_seasons', 'league_results', 'league_podiums', 'league_messages', 'report_evidence']) {
    for (const sql of [`select * from public.${name}`, `delete from public.${name}`]) await assert.rejects(as(ALICE, sql), DENIED, sql);
  }
  for (const sql of [`league_sync('${mine}')`, `league_member_out('${mine}')`, `league_ranking('${mine}', current_date, true)`,
    `rate_allow('${BOB}', 'x', 1, '1 hour')`, `league_has_played('${BOB}', current_date)`, `league_clean()`, `chat_problem('x')`]) {
    await assert.rejects(call(ALICE, sql), DENIED, sql);
  }
  for (const sql of ['my_leagues()', `league_home('${mine}')`, `league_create('Pirates')`, `league_join('x')`]) {
    await assert.rejects(as(null, `select public.${sql}`, 'anon'), DENIED, sql);
  }
  assert.equal((await call(null, 'my_leagues()')).status, 'not_authenticated');
});

test('quelqu’un d’extérieur reçoit partout la même réponse', async () => {
  const mine = await league([ALICE, BOB]);
  const [{ m }] = await rows(`select id as m from public.league_members where user_id = '${BOB}'`);
  const day = await today();
  for (const target of [mine, id(999)]) {
    for (const sql of [`league_home('${target}')`, `league_day('${target}', '${day}')`, `league_chat('${target}', '${day}')`, `league_post('${target}', 'Salut')`,
      `league_invite('${target}')`, `league_leave('${target}')`, `league_delete('${target}')`, `league_remove_member('${target}', '${m}')`]) {
      assert.deepEqual(await call(EVE, sql), { status: 'not_available' }, sql);
    }
  }
  assert.deepEqual((await call(EVE, 'my_leagues()')).leagues, []);
  // Un simple membre ne peut pas faire l'admin, ni voir le code.
  for (const sql of [`league_invite('${mine}')`, `league_delete('${mine}')`, `league_remove_member('${mine}', '${m}')`]) {
    assert.equal((await call(BOB, sql)).status, 'not_available', sql);
  }
  assert.equal((await call(BOB, `league_home('${mine}')`)).invite, null);
  assert.match((await call(ALICE, `league_home('${mine}')`)).invite.code, /^[0-9A-F]{20}$/);
});

test('créer : nom contrôlé, 5 ligues au maximum', async () => {
  for (const name of [null, 'ab', '   a   ', 'x'.repeat(31)]) assert.equal((await call(ALICE, `league_create(${quote(name)})`)).status, 'invalid');
  for (const name of ['Les connards', 'va sur pirate.com']) assert.equal((await call(ALICE, `league_create('${name}')`)).status, 'forbidden');
  for (let i = 0; i < 5; i++) assert.equal((await call(ALICE, `league_create('Ligue ${i}')`)).status, 'ok');
  assert.equal((await call(ALICE, `league_create('Ligue 6')`)).status, 'too_fast');
  await calm();
  assert.equal((await call(ALICE, `league_create('Ligue 6')`)).status, 'limit');
  const other = await league([BOB]);
  const { code } = await call(BOB, `league_invite('${other}')`);
  assert.equal((await call(ALICE, `league_join('${code}')`)).status, 'limit');
});

test('invitation : 7 jours, un seul code à la fois, 10 essais par heure, 20 membres', async () => {
  const mine = await league([ALICE]);
  const { code: old } = await call(ALICE, `league_invite('${mine}')`);
  const { code } = await call(ALICE, `league_invite('${mine}')`);
  assert.notEqual(old, code);
  assert.equal((await call(BOB, `league_join('${old}')`)).status, 'invalid');
  assert.equal((await call(BOB, `league_join(null)`)).status, 'invalid');
  assert.equal((await call(BOB, `league_join('${code.toLowerCase().replace(/(.{5})/g, '$1-')}')`)).status, 'ok'); // recopié à la main
  assert.equal((await call(BOB, `league_join('${code}')`)).status, 'ok'); // déjà membre : pas de doublon
  await db.exec(`update public.league_invites set expires_at = now()`);
  assert.equal((await call(CARLA, `league_join('${code}')`)).status, 'invalid');
  await db.exec(`update public.league_invites set expires_at = now() + interval '1 day'`);
  for (let i = 0; i < 9; i++) assert.equal((await call(CARLA, `league_join('FAUX${i}')`)).status, 'invalid');
  assert.equal((await call(CARLA, `league_join('${code}')`)).status, 'too_fast');
  for (let n = 4; n <= 21; n++) assert.equal((await call(id(n), `league_join('${code}')`)).status, 'ok', String(n));
  assert.equal((await rows('select count(*)::int as n from public.league_members'))[0].n, 20);
  assert.equal((await call(id(22), `league_join('${code}')`)).status, 'full');
});

test('retirer : impossible de revenir sans une nouvelle invitation', async () => {
  const mine = await league([ALICE, BOB, CARLA]);
  const code = (await call(ALICE, `league_home('${mine}')`)).invite.code;
  const [{ m }] = await rows(`select id as m from public.league_members where user_id = '${BOB}'`);
  const [{ a }] = await rows(`select id as a from public.league_members where user_id = '${ALICE}'`);
  assert.equal((await call(ALICE, `league_remove_member('${mine}', '${a}')`)).status, 'not_available'); // pas soi-même
  assert.equal((await call(ALICE, `league_remove_member('${mine}', '${m}')`)).status, 'ok');
  assert.equal((await call(BOB, `league_home('${mine}')`)).status, 'not_available');
  assert.equal((await call(BOB, `league_join('${code}')`)).status, 'invalid');
  assert.equal((await call(ALICE, `league_remove_member('${mine}', '${m}')`)).status, 'not_available');
  const { code: fresh } = await call(ALICE, `league_invite('${mine}')`);
  assert.equal((await call(BOB, `league_join('${fresh}')`)).status, 'ok');
  assert.equal((await rows(`select count(*)::int as n from public.league_members where user_id = '${BOB}'`))[0].n, 1);
});

test('partir : l’admin est remplacé par le plus ancien ; seul, la ligue disparaît', async () => {
  const mine = await league([ALICE, BOB, CARLA]);
  await call(ALICE, `league_leave('${mine}')`);
  assert.equal((await call(BOB, `league_home('${mine}')`)).admin, true);
  assert.equal((await call(CARLA, `league_home('${mine}')`)).admin, false);
  await call(BOB, `league_leave('${mine}')`);
  assert.equal((await call(CARLA, `league_home('${mine}')`)).admin, true);
  await call(CARLA, `league_leave('${mine}')`);
  for (const name of ['leagues', 'league_members', 'league_seasons']) assert.equal((await rows(`select 1 from public.${name}`)).length, 0);
});

test('un jour : points par place, départage au temps, égalité, partie abandonnée, absent', async () => {
  const mine = await league([ALICE, BOB, CARLA, DAVID, EVE, id(6)], 1);
  await play(-1, [[ALICE, 800, 60000], [BOB, 800, 40000], [CARLA, 800, 60000], [DAVID, 900, 90000], [EVE, 800, 100, false]]);
  const home = await call(ALICE, `league_home('${mine}')`);
  // Eve a quitté sa partie : son score reste, avec le temps le plus long possible (aucune manche ici : 0 s).
  const result = await call(ALICE, `league_day('${mine}', '${await today(-1)}')`);
  assert.equal(result.final, true);
  const by = Object.fromEntries(result.results.map((line) => [line.name, [line.rank, line.points]]));
  assert.deepEqual(by.joueuse4, [1, 100]);
  assert.deepEqual([by.joueuse1, by.joueuse3], [[4, 55], [4, 55]]); // même score et même temps
  assert.equal(result.results.length, 5); // la sixième n'a pas joué
  assert.deepEqual(home.standings.at(-1).points, 0);
  assert.equal(home.standings.find((line) => line.name === 'joueuse4').days_won, 1);
  assert.equal(result.results.filter((line) => line.me).length, 1);
});

test('partie abandonnée : le temps compté est le plus long possible', async () => {
  const mine = await league([ALICE, BOB], 1);
  const challenge = await play(-1, [[ALICE, 500, 199000], [BOB, 500, 1000, false]]);
  await db.exec(`insert into public.quiz_questions (question, correct_answer, wrong_answer_1, wrong_answer_2, wrong_answer_3, explanation, source_url)
    select 'Question de test ' || n || ' ?', 'a' || n, 'b' || n, 'c' || n, 'd' || n, 'Explication', 'https://exemple.test' from generate_series(1, 10) n;
    insert into public.arena_rounds (challenge_id, position, question_id) select '${challenge}', row_number() over (), id from public.quiz_questions`);
  const { results } = await call(ALICE, `league_day('${mine}', '${await today(-1)}')`);
  assert.deepEqual(results.map((line) => [line.name, line.rank, line.time_ms]), [['joueuse1', 1, 199000], ['joueuse2', 2, 200000]]);
});

test('les jours figés ne bougent plus, et le moment où on ouvre la ligue ne change rien', async () => {
  const mine = await league([ALICE, BOB], 3);
  for (const shift of [-3, -2, -1]) await play(shift, [[ALICE, 500], [BOB, 600]]);
  const one = await call(ALICE, `league_home('${mine}')`);
  await db.exec(`update public.arena_attempts set score = 1000 where user_id = '${ALICE}'`);
  const two = await call(ALICE, `league_home('${mine}')`);
  assert.deepEqual(two, one);
  assert.deepEqual(table(two), [['joueuse2', 1, 300], ['joueuse1', 2, 255]]);
  assert.equal(two.results.length, 6);
  assert.equal(two.season.day, 4);
});

test('une saison : 19 meilleurs jours sur 21, podium figé, saison suivante', async () => {
  const mine = await league([ALICE, BOB, CARLA], 21);
  // Alice gagne 19 fois et rate 2 jours : elle a le même total que si elle avait tout gagné.
  for (let day = 21; day >= 1; day--) await play(-day, day > 2 ? [[ALICE, 900], [BOB, 500]] : [[BOB, 500]]);
  const home = await call(CARLA, `league_home('${mine}')`);
  assert.deepEqual([home.season.number, home.season.day, home.season.days_counted, home.season.starts_on], [2, 1, 19, await today()]);
  assert.deepEqual(table(home).map((line) => line[2]), [0, 0, 0]);
  const [past] = home.past_seasons;
  // Bob : 2 victoires (100) et 17 deuxièmes places (85) sur ses 19 meilleurs jours.
  assert.deepEqual(past.podium.map((line) => [line.name, line.rank, line.points]), [['joueuse1', 1, 1900], ['joueuse2', 2, 200 + 17 * 85]]);
  assert.equal(home.streak, 0); // les 2 derniers jours, une seule personne a joué
});

test('longue absence : les saisons vides ne s’empilent pas', async () => {
  const mine = await league([ALICE, BOB], 100);
  const home = await call(ALICE, `league_home('${mine}')`);
  assert.deepEqual([home.season.number, home.season.day, home.past_seasons.length], [2, 1, 1]);
});

test('arrivée en cours de saison : les jours d’avant ne comptent pas', async () => {
  const mine = await league([ALICE], 2);
  await play(-1, [[ALICE, 500], [BOB, 900]]);
  const { code } = await call(ALICE, `league_invite('${mine}')`);
  await call(BOB, `league_join('${code}')`);
  assert.deepEqual(table(await call(BOB, `league_home('${mine}')`)), [['joueuse1', 1, 100], ['joueuse2', 2, 0]]);
});

test('série de la ligue : au moins 2 joueurs, un jour sans défi ne casse rien', async () => {
  const mine = await league([ALICE, BOB, CARLA], 6);
  const streak = async () => (await call(CARLA, `league_home('${mine}')`)).streak;
  await play(-6, [[ALICE, 1], [BOB, 1]]);
  await play(-5, [[ALICE, 1]]);
  await play(-4, [[ALICE, 1], [BOB, 1]]); // rien le jour -3 : pas de défi
  await play(-2, [[ALICE, 1], [CARLA, 1]]);
  await play(-1, [[ALICE, 1], [BOB, 1]]);
  assert.equal(await streak(), 3);
  await play(0, [[ALICE, 1]]);
  assert.equal(await streak(), 3); // aujourd'hui n'est pas fini : la série tient encore
  await play(0, [[BOB, 1]]);
  assert.equal(await streak(), 4);
});

test('aujourd’hui : scores et messages cachés tant que je n’ai pas fini', async () => {
  const mine = await league([ALICE, BOB]);
  const day = await today();
  await play(0, [[ALICE, 700], [BOB, 900, 5000, false]]);
  assert.deepEqual(await call(BOB, `league_day('${mine}', '${day}')`), { status: 'locked', day, players: 1 });
  assert.deepEqual(await call(BOB, `league_chat('${mine}', '${day}')`), { status: 'locked' });
  assert.deepEqual(await call(BOB, `league_post('${mine}', 'La réponse est B')`), { status: 'locked' });
  assert.equal((await call(ALICE, `league_post('${mine}', 'La réponse est B')`)).status, 'ok');
  for (const sql of ['my_leagues()', `league_home('${mine}')`]) {
    const seen = JSON.stringify(await call(BOB, sql));
    assert.ok(!/700|900|réponse/.test(seen), seen);
  }
  const live = await call(ALICE, `league_day('${mine}', '${day}')`);
  assert.deepEqual([live.final, live.results.length], [false, 1]); // la partie en cours de Bob ne se voit pas
  await db.exec('update public.arena_attempts set finished_at = now()');
  assert.equal((await call(BOB, `league_chat('${mine}', '${day}')`)).messages[0].body, 'La réponse est B');
  assert.equal((await call(BOB, `league_day('${mine}', '${await today(1)}')`)).status, 'not_available');
});

test('chat : jours passés lisibles mais fermés, rien d’avant mon arrivée', async () => {
  const mine = await league([ALICE, BOB]);
  await play(0, [[ALICE, 1]]);
  await call(ALICE, `league_post('${mine}', 'Hier')`);
  await db.exec(`update public.arena_challenges set day = day - 1; update public.league_members set joined_on = joined_on - 1;
    update public.league_seasons set starts_on = starts_on - 1, closed_through = closed_through - 1`);
  const day = await today(-1);
  assert.equal((await call(BOB, `league_chat('${mine}', '${day}')`)).messages.length, 1); // Bob n'a pas joué hier
  assert.equal((await call(ALICE, `league_post('${mine}', 'Encore')`)).status, 'locked');
  const { code } = await call(ALICE, `league_invite('${mine}')`);
  await call(CARLA, `league_join('${code}')`);
  assert.equal((await call(CARLA, `league_chat('${mine}', '${day}')`)).status, 'not_available');
});

test('chat : longueur, liens, insultes, caractères cachés, 5 messages par minute', async () => {
  const mine = await league([ALICE]);
  await play(0, [[ALICE, 1]]);
  const post = async (text) => (await call(ALICE, `league_post('${mine}', ${quote(text)})`)).status;
  for (const text of [null, '', '  \n ', 'x'.repeat(301), 'a\u202Eb', 'a\u200Bb', 'a\u0007b']) assert.equal(await post(text), 'invalid', JSON.stringify(text));
  for (const text of ['https://x.y', 'va sur www.truc', 'regarde pirate.com vite', 'PIRATE.FR', 't.me/abc', 'discord.gg/abc']) assert.equal(await post(text), 'link', text);
  for (const text of ['espèce de connard', 'C0NNARD !', 'sale nègre', 'fdp', 'conn4rd']) assert.equal(await post(text), 'forbidden', text);
  for (const text of ['Merde, raté…', '👨‍👩‍👧 🎉 ❤️', 'Trop fort.Bravo', '3.5 sur 5\nbien joué', 'x'.repeat(300)]) assert.equal(await post(text), 'ok', text);
  assert.equal(await post('un de trop'), 'too_fast');
});

test('chat : seulement les nouveaux, 50 par appel, aucun oublié, 10 appels par minute', async () => {
  const mine = await league([ALICE, BOB]);
  const challenge = await play(0, [[ALICE, 1], [BOB, 1]]);
  await db.exec(`insert into public.league_messages (season_id, member_id, challenge_id, body)
    select s.id, m.id, '${challenge}', 'M' || n from generate_series(1, 120) n, public.league_seasons s, public.league_members m where m.user_id = '${ALICE}' order by n`);
  const day = await today();
  const chat = (rest = '') => call(BOB, `league_chat('${mine}', '${day}'${rest})`);
  const names = (page) => page.messages.map((message) => message.body);
  const latest = await chat();
  assert.deepEqual([names(latest).length, names(latest)[0], names(latest).at(-1)], [50, 'M71', 'M120']);
  const older = await chat(`, null, ${latest.messages[0].seq}`);
  assert.deepEqual([names(older)[0], names(older).at(-1)], ['M21', 'M70']);
  const next = await chat(`, ${older.messages[0].seq}`);
  assert.deepEqual([names(next).length, names(next)[0], names(next).at(-1)], [50, 'M22', 'M71']);
  assert.deepEqual(names(await chat(`, ${latest.messages.at(-1).seq}`)), []);
  for (let i = 0; i < 6; i++) assert.equal((await chat()).status, 'ok');
  assert.equal((await chat()).status, 'too_fast');
});

test('blocage : aucun message dans les deux sens, « Joueur masqué », scores gardés', async () => {
  const mine = await league([ALICE, BOB, CARLA], 1);
  await play(-1, [[ALICE, 5], [BOB, 9]]);
  await play(0, [[ALICE, 1], [BOB, 1], [CARLA, 1]]);
  const day = await today();
  await call(ALICE, `league_post('${mine}', 'de Alice')`);
  await call(BOB, `league_post('${mine}', 'de Bob')`);
  const read = async (user) => (await call(user, `league_chat('${mine}', '${day}')`)).messages.map((message) => message.body);
  assert.equal((await read(ALICE)).length, 2);
  await as(ALICE, `insert into public.blocks (blocker_id, blocked_id) values ('${ALICE}', '${BOB}')`);
  assert.deepEqual(await read(ALICE), ['de Alice']);
  assert.deepEqual(await read(BOB), ['de Bob']);
  assert.equal((await read(CARLA)).length, 2);
  assert.deepEqual(table(await call(ALICE, `league_home('${mine}')`))[0], ['Joueur masqué', 1, 100]);
  const [{ g }] = await rows(`select id as g from public.league_messages where body = 'de Bob'`);
  assert.equal((await call(ALICE, `league_message_report('${g}', 'spam')`)).status, 'not_available');
});

test('retirer un message : l’auteur ou l’admin, et l’écran déjà ouvert le sait', async () => {
  const mine = await league([ALICE, BOB, CARLA]);
  await play(0, [[ALICE, 1], [BOB, 1], [CARLA, 1]]);
  const { id: message } = await call(BOB, `league_post('${mine}', 'Oups')`);
  const { id: second } = await call(BOB, `league_post('${mine}', 'Encore')`);
  for (const user of [CARLA, EVE]) assert.equal((await call(user, `league_message_remove('${message}')`)).status, 'not_available');
  assert.equal((await call(BOB, `league_message_remove('${message}')`)).status, 'ok');
  assert.equal((await call(ALICE, `league_message_remove('${second}')`)).status, 'ok');
  const chat = await call(CARLA, `league_chat('${mine}', '${await today()}')`);
  assert.deepEqual([chat.messages, chat.removed.sort()], [[], [message, second].sort()]);
  assert.deepEqual(await rows('select body from public.league_messages'), [{ body: null }, { body: null }]); // le texte est effacé
});

test('signaler : la copie reste jusqu’au traitement, même si la ligue est supprimée', async () => {
  const mine = await league([ALICE, BOB]);
  await play(0, [[ALICE, 1], [BOB, 1]]);
  const { id: message } = await call(ALICE, `league_post('${mine}', 'Méchant')`);
  const report = (user, reason, details = null) => call(user, `league_message_report('${message}', ${quote(reason)}, ${quote(details)})`);
  assert.equal((await report(BOB, 'nul')).status, 'invalid');
  assert.equal((await report(BOB, 'other')).status, 'invalid');
  assert.equal((await report(ALICE, 'spam')).status, 'not_available'); // le sien
  assert.equal((await report(EVE, 'spam')).status, 'not_available'); // pas membre
  assert.equal((await report(BOB, 'harassment')).status, 'ok');
  assert.equal((await report(BOB, 'harassment')).status, 'ok'); // deux fois : un seul signalement
  await call(ALICE, `league_delete('${mine}')`);
  assert.equal((await rows('select 1 from public.league_messages')).length, 0);
  assert.deepEqual(await rows('select body, author_id from public.report_evidence'), [{ body: 'Méchant', author_id: ALICE }]);
  await db.exec(`update public.reports set status = 'reviewing'`);
  assert.equal((await rows('select 1 from public.report_evidence')).length, 1);
  await db.exec(`update public.reports set status = 'resolved'`);
  assert.equal((await rows('select 1 from public.report_evidence')).length, 0);
  assert.equal((await rows('select 1 from public.reports')).length, 1);
});

test('modération : le personnel peut retirer un message, pas les autres', async () => {
  const mine = await league([ALICE, BOB]);
  await play(0, [[ALICE, 1]]);
  const { id: message } = await call(ALICE, `league_post('${mine}', 'Méchant')`);
  await assert.rejects(call(BOB, `moderate_content('league_message', '${message}', true)`), /accès refusé/);
  await db.exec(`insert into public.user_roles values ('${EVE}', 'moderator')`);
  await call(EVE, `moderate_content('league_message', '${message}', true)`);
  assert.equal((await rows('select body from public.league_messages'))[0].body, null);
  assert.equal((await rows('select 1 from public.moderation_log')).length, 1);
});

test('les messages partent 30 jours après la fin de la saison, les résultats restent', async () => {
  const mine = await league([ALICE, BOB]);
  await play(0, [[ALICE, 1], [BOB, 1]]);
  await call(ALICE, `league_post('${mine}', 'Vieux')`);
  const older = (days) => db.exec(`update public.league_seasons set starts_on = starts_on - ${days}, ends_on = ends_on - ${days}, closed_through = closed_through - ${days} where number = 1;
    update public.league_members set joined_on = joined_on - ${days}; update public.arena_challenges set day = day - ${days}`);
  await older(50); // saison finie depuis 30 jours
  await call(BOB, 'my_leagues()');
  assert.equal((await rows('select 1 from public.league_messages')).length, 1);
  await db.exec('update public.league_seasons set starts_on = starts_on - 1, ends_on = ends_on - 1 where number = 1');
  await calm();
  await call(CARLA, `league_create('Une autre ligue')`); // n'importe quelle ligue ouverte fait le ménage
  assert.equal((await rows('select 1 from public.league_messages')).length, 0);
  assert.equal((await rows('select 1 from public.league_results')).length, 2);
});

test('compte supprimé : admin transmis, messages effacés, résultats et podiums sans nom', async () => {
  const mine = await league([ALICE, BOB, CARLA], 22);
  for (let day = 22; day >= 1; day--) await play(-day, [[ALICE, 900], [BOB, 500]]);
  await play(0, [[ALICE, 900], [BOB, 500]]);
  await call(ALICE, `league_post('${mine}', 'Bonjour')`);
  await call(BOB, `league_post('${mine}', 'Salut')`);
  const { id: reported } = await call(ALICE, `league_post('${mine}', 'Signalé')`);
  await call(BOB, `league_message_report('${reported}', 'spam')`);
  // Personne n'a ouvert la ligue depuis hier : rien n'est encore figé.
  await db.exec('delete from public.league_results; delete from public.league_podiums; delete from public.league_seasons where number > 1');
  await db.exec(`update public.league_seasons set finished_at = null, closed_through = starts_on - 1`);
  const alone = await league([ALICE]);
  await db.exec(`insert into public.league_messages (season_id, member_id, challenge_id, body)
    select s.id, m.id, c.id, 'à effacer' from public.league_seasons s, public.league_members m, public.arena_challenges c
    where s.league_id = '${mine}' and m.league_id = '${mine}' and m.user_id = '${ALICE}' and c.day = public.arena_day()`);

  await db.exec(`set role supabase_auth_admin; delete from auth.users where id = '${ALICE}'; reset role`);

  for (const { t } of await rows(`select c.oid::regclass::text as t from pg_class c where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)) {
    assert.equal((await rows(`select count(*)::int as n from ${t} x where x::text like '%${ALICE}%'`))[0].n, 0, t);
  }
  assert.equal((await rows(`select 1 from public.leagues where id = '${alone}'`)).length, 0); // elle y était seule
  assert.equal((await rows(`select 1 from public.report_evidence`)).length, 0);
  assert.deepEqual((await rows('select body from public.league_messages')).filter((row) => row.body !== 'Salut'), []);
  const home = await call(BOB, `league_home('${mine}')`);
  assert.equal(home.admin, true); // Bob était là avant Carla
  assert.deepEqual(home.standings.map((line) => line.name).sort(), ['joueuse2', 'joueuse3']);
  assert.deepEqual(home.past_seasons[0].podium.map((line) => [line.name, line.rank, line.points]), [['Ancien membre', 1, 1900], ['joueuse2', 2, 1615]]);
  const day = await call(CARLA, `league_day('${mine}', '${await today(-1)}')`);
  assert.deepEqual(day.results.map((line) => [line.name, line.points]), [['Ancien membre', 100], ['joueuse2', 85]]);
});

test('une panne des ligues n’empêche jamais de supprimer son compte', async () => {
  await league([ALICE, BOB]);
  await db.exec(`create or replace function public.league_sync(p_league uuid) returns void language plpgsql as $$ begin raise exception 'panne'; end $$`);
  await db.exec(`set role supabase_auth_admin; delete from auth.users where id = '${ALICE}'; reset role`);
  assert.equal((await rows(`select 1 from auth.users where id = '${ALICE}'`)).length, 0);
  assert.equal((await rows(`select role from public.league_members where user_id = '${BOB}'`))[0].role, 'admin');
});

test('aucun XP, aucun badge', async () => {
  const mine = await league([ALICE, BOB], 21);
  for (let day = 21; day >= 1; day--) await play(-day, [[ALICE, 900], [BOB, 500]]);
  const before = [await rows('select * from public.user_stats order by user_id'), await rows('select * from public.xp_events'), await rows('select * from public.user_badge_tiers')];
  await call(ALICE, `league_home('${mine}')`);
  assert.deepEqual([await rows('select * from public.user_stats order by user_id'), await rows('select * from public.xp_events'), await rows('select * from public.user_badge_tiers')], before);
});
