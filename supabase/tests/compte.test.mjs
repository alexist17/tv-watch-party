// Tests du pseudo, de la suppression de compte et du plafond des favoris (fichier SQL 09i).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { filesBefore } from './migrations.mjs';

const read = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
const SQL_09I = read('09i_compte.sql');
const ALICE = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const DENIED = /permission denied/;

// Comme chez Supabase : "auth.users" appartient à un autre rôle, qui n'a aucun
// droit sur nos tables. C'est lui qui supprime les comptes.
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
for (const name of filesBefore('09i')) await model.exec(read(name));
await model.exec(`insert into auth.users (id) values ('${ALICE}'), ('${BOB}')`);
const first = await model.exec(SQL_09I);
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
const choose = async (user, name) => (await as(user, `select public.set_username(${name === null ? 'null' : `'${name}'`}) as r`))[0].r;
const forbidden = async (name) => (await rows(`select public.username_forbidden('${name}') as r`))[0].r;
const forgetTries = () => db.exec('delete from public.rate_events');
const later = (days) => db.exec(`update public.profiles set username_changed_at = username_changed_at - interval '${days} days';
  update public.username_history set freed_at = freed_at - interval '${days} days'`);

test('tous les contrôles affichent OK, même relancé, et aucun pseudo ne change', async () => {
  const before = await rows('select id, username from public.profiles order by id');
  const again = await db.exec(SQL_09I);
  for (const result of [first, again]) {
    const checks = result.at(-1).rows;
    assert.equal(checks.length, 9);
    assert.deepEqual(checks.filter((check) => check.resultat !== 'OK'), []);
  }
  assert.deepEqual(await rows('select id, username from public.profiles order by id'), before);
});

test('format : 3 à 20 lettres, chiffres, _ et -', async () => {
  for (const name of ['ab', 'a'.repeat(21), 'Élodie', 'a b c', 'a.b.c', 'abc\n', '', null, 'аlex1']) {
    assert.equal((await choose(ALICE, name)).status, 'invalid', String(name));
  }
  assert.equal((await choose(ALICE, '___')).status, 'forbidden');
  assert.deepEqual(await choose(ALICE, 'Cine-Fan_7'), { status: 'ok', username: 'Cine-Fan_7' });
});

test('unique sans tenir compte des majuscules, même en écrivant dans la table', async () => {
  assert.equal((await choose(ALICE, 'Zorro')).status, 'ok');
  assert.equal((await choose(BOB, 'zORRO')).status, 'taken');
  await assert.rejects(db.query(`update public.profiles set username = 'ZORRO' where id = '${BOB}'`), /profiles_username_lower_key/);
});

test('premier choix libre, puis 30 jours ; changer la casse compte aussi', async () => {
  const mine = async () => (await as(ALICE, 'select public.my_account() as r'))[0].r;
  assert.deepEqual([(await mine()).chosen, (await mine()).can_change_at], [false, null]);
  assert.equal((await choose(ALICE, 'Zorro')).status, 'ok');
  assert.equal((await choose(ALICE, 'Zorro')).status, 'ok'); // le même : rien ne change
  const refused = await choose(ALICE, 'Batman');
  assert.equal(refused.status, 'too_soon');
  assert.equal(refused.can_change_at, (await mine()).can_change_at);
  await later(29);
  assert.equal((await choose(ALICE, 'ZORRO')).status, 'too_soon');
  await later(1.1);
  assert.equal((await choose(ALICE, 'ZORRO')).status, 'ok');
  assert.equal((await rows('select * from public.username_history')).length, 0); // même pseudo : rien d'abandonné
});

test('un pseudo abandonné reste bloqué 30 jours, sans lien, puis disparaît', async () => {
  await choose(ALICE, 'Zorro');
  await later(31);
  await choose(ALICE, 'Batman');
  const kept = await rows('select * from public.username_history');
  assert.deepEqual(kept.map((row) => Object.keys(row).sort()), [['freed_at', 'username']]);
  assert.equal(kept[0].username, 'zorro'); // le pseudo automatique d'avant n'est pas gardé
  assert.equal((await choose(BOB, 'ZORRO')).status, 'taken');
  await later(31);
  await as(BOB, 'select public.my_account()'); // ouvrir son profil suffit à faire le ménage
  assert.equal((await rows('select * from public.username_history')).length, 0);
  assert.equal((await choose(BOB, 'ZORRO')).status, 'ok');
});

test('mots interdits : déguisements refusés, vrais mots acceptés', async () => {
  for (const name of ['admin', 'Admin_2', 'adm1n', 'ADM-IN', 'admin99', 'xAdmin', 'SupportTV', 'support_app', 'moderateur1',
    'TVWatchParty', 'tv-watch-party', 'W4tchParty', 'team', 'user_abc', 'USER_1', 'c0nnard', 'Connnnard', 'le_con', 'con12', 'puuuute',
    'NiqueTout', 'fdp-93', 'f_u_c_k', 'GrosNazi', 'h1tler88', 'joueur_masque', 'info7']) {
    assert.equal(await forbidden(name), true, name);
  }
  for (const name of ['badminton', 'unique', 'Monique', 'Connor', 'Conan', 'computer', 'dispute', 'supporter', 'TeamRocket',
    'Tanzania', 'Nigeria', 'Niger', 'sagouine', 'culture', 'habite', 'orbite', 'Mandela', 'Alex_17', 'user1', 'utilisateur', 'super_info', 'Django', 'a-b-c']) {
    assert.equal(await forbidden(name), false, name);
  }
});

test('10 essais par heure', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await choose(ALICE, 'admin')).status, 'forbidden');
  assert.equal((await choose(ALICE, 'Zorro')).status, 'too_fast');
  assert.equal((await choose(BOB, 'Zorro')).status, 'ok');
  await db.exec(`update public.rate_events set created_at = created_at - interval '61 minutes'`);
  assert.equal((await choose(ALICE, 'Batman')).status, 'ok');
});

test('l’app ne peut ni écrire le pseudo, ni lire le nom affiché, ni ouvrir les tables', async () => {
  const mine = `where id = '${ALICE}'`;
  for (const sql of [`update public.profiles set username = 'pirate' ${mine}`, `update public.profiles set display_name = 'x' ${mine}`,
    `update public.profiles set username_changed_at = null ${mine}`, 'select display_name from public.profiles',
    'select username_changed_at from public.profiles', 'select * from public.profiles', 'select * from public.username_words',
    'select * from public.username_history', `insert into public.username_words values ('test', 'mot')`, 'delete from public.username_history',
    `select public.account_delete_allow('${BOB}')`, `select public.username_forbidden('x')`, 'select public.username_history_clean()']) {
    await assert.rejects(as(ALICE, sql), DENIED, sql);
  }
  for (const sql of ['select public.my_account()', `select public.set_username('pirate')`]) {
    await assert.rejects(as(null, sql, 'anon'), DENIED, sql);
  }
  // Ce qui doit continuer à marcher.
  await as(ALICE, `update public.profiles set bio = 'Salut', share_tracking = true, show_badges = true ${mine}`);
  assert.equal((await as(BOB, `select id, username, bio, avatar_url from public.profiles ${mine}`)).length, 1);
  await as(BOB, 'select * from public.watch_entries');
  await as(BOB, 'select * from public.user_badge_tiers');
});

test('50 acteurs préférés au maximum, même en un seul envoi', async () => {
  await db.exec(`insert into public.people (external_id, name) select n::text, 'Actrice ' || n from generate_series(1, 60) n`);
  const people = (await rows('select id from public.people order by external_id::int')).map((row) => row.id);
  const add = (user, ids) => as(user, `insert into public.favorite_people (user_id, person_id) values ${ids.map((id) => `('${user}', '${id}')`)}`);
  await assert.rejects(add(ALICE, people.slice(0, 51)), /limite_favoris/);
  await add(ALICE, people.slice(0, 50));
  await assert.rejects(add(ALICE, [people[50]]), /limite_favoris/);
  await add(BOB, [people[50]]);
  await as(ALICE, `delete from public.favorite_people where person_id = '${people[0]}'`);
  await add(ALICE, [people[50]]);
  await assert.rejects(add(ALICE, [people[50]]), /duplicate key/); // déjà là : l'app sait que ce n'est pas la limite
});

test('5 essais de suppression par heure, comptés par personne', async () => {
  const allow = async (user) => (await as(null, `select public.account_delete_allow('${user}') as r`, 'service_role'))[0].r;
  for (let i = 0; i < 5; i++) assert.equal(await allow(ALICE), true);
  assert.equal(await allow(ALICE), false);
  assert.equal(await allow(BOB), true);
  await db.exec(`update public.rate_events set created_at = created_at - interval '61 minutes'`);
  assert.equal(await allow(ALICE), true);
});

test('supprimer un compte efface tout ce qui est à lui, et rien des autres', async () => {
  await choose(ALICE, 'Zorro');
  await choose(BOB, 'Batman');
  await forgetTries();
  await db.exec(`
    insert into public.titles (id, external_id, media_type, title, release_date) values
      ('aaaaaaaa-0000-4000-8000-000000000001', 'movie:1', 'movie', 'Film', '2000-01-01'),
      ('aaaaaaaa-0000-4000-8000-000000000002', 'tv:1', 'tv', 'Série', '2000-01-01');
    insert into public.episodes (id, title_id, external_id, season_number, episode_number, name)
      values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002', '1', 1, 1, 'Un');
    insert into public.people (id, external_id, name) values ('cccccccc-0000-4000-8000-000000000001', '1', 'Actrice');`);
  for (const user of [ALICE, BOB]) {
    const other = user === ALICE ? BOB : ALICE;
    await as(user, 'select public.checkin()');
    await as(user, `insert into public.watch_entries (user_id, title_id, status, rating) values ('${user}', 'aaaaaaaa-0000-4000-8000-000000000001', 'completed', 9)`);
    await as(user, `insert into public.episode_entries (user_id, episode_id, rating) values ('${user}', 'bbbbbbbb-0000-4000-8000-000000000001', 9)`);
    await as(user, `insert into public.favorite_people (user_id, person_id) values ('${user}', 'cccccccc-0000-4000-8000-000000000001')`);
    await as(user, `insert into public.comments (author_id, title_id, body) values ('${user}', 'aaaaaaaa-0000-4000-8000-000000000001', 'Super')`);
    await as(user, `insert into public.follows (follower_id, followee_id) values ('${user}', '${other}')`);
  }
  await db.exec(`insert into public.comments (author_id, title_id, body, parent_id)
      select '${BOB}', title_id, 'Réponse chez Alice', id from public.comments where author_id = '${ALICE}';
    insert into public.comments (author_id, title_id, body, parent_id)
      select '${ALICE}', title_id, 'Réponse chez Bob', id from public.comments where author_id = '${BOB}' and parent_id is null;
    insert into public.reports (reporter_id, target_type, target_id, reason, handled_by)
      select '${BOB}', 'comment', id, 'spam', '${ALICE}' from public.comments where author_id = '${BOB}' limit 1;
    insert into public.bulk_actions (user_id, person_id, status, title_count) values ('${ALICE}', 'cccccccc-0000-4000-8000-000000000001', 'completed', 3)`);

  const links = await rows(`select k.conrelid::regclass::text as t, a.attname as c from pg_constraint k
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f' and k.confrelid = 'auth.users'::regclass`);
  const count = async (user) => (await Promise.all(links.map(async ({ t, c }) =>
    [`${t}.${c}`, (await rows(`select count(*)::int as n from ${t} where ${c} = '${user}'`))[0].n]))).filter(([, n]) => n > 0);
  const filled = await count(ALICE);
  assert.ok(filled.length >= 10, JSON.stringify(filled)); // le test porte bien sur un compte rempli
  const xp = (await rows(`select xp, current_streak from public.user_stats where user_id = '${BOB}'`))[0];

  await db.exec(`set role supabase_auth_admin; delete from auth.users where id = '${ALICE}'; reset role`);

  assert.deepEqual(await count(ALICE), []);
  // Aucune colonne d'aucune table ne contient encore son identifiant.
  for (const { t } of await rows(`select c.oid::regclass::text as t from pg_class c where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)) {
    assert.equal((await rows(`select count(*)::int as n from ${t} x where x::text like '%${ALICE}%'`))[0].n, 0, t);
  }
  assert.equal((await rows(`select count(*)::int as n from public.comments where author_id = '${BOB}'`))[0].n, 1); // sa réponse chez Alice est partie avec le commentaire
  assert.equal((await rows(`select count(*)::int as n from public.watch_entries where user_id = '${BOB}'`))[0].n, 2); // le film et la série
  assert.deepEqual((await rows(`select xp, current_streak from public.user_stats where user_id = '${BOB}'`))[0], xp);
  assert.deepEqual((await rows('select username from public.username_history')).map((row) => row.username), ['zorro']);
  assert.equal((await choose(BOB, 'Batman')).status, 'ok');
  // Son ancien jeton, valable encore un peu, ne permet plus d'écrire.
  await assert.rejects(choose(ALICE, 'Pirate'), /foreign key/);
  assert.equal((await as(ALICE, 'select public.my_account() as r'))[0].r, null);
});
