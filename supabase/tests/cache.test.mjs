// Tests de la mémoire du catalogue (fichier SQL 09f).
// Lancer avec : npm run test:db

import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const SQL_09F = readFileSync(new URL('../migrations/09f_cache_catalogue.sql', import.meta.url), 'utf8');

test('09f : trois « OK » deux fois, fermé à l’app, ouvert à la fonction serveur', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated;`); // comme chez Supabase
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await db.exec(SQL_09F)).at(-1).rows.map((r) => r.resultat), ['OK', 'OK', 'OK']);
  }
  const save = (n) => `insert into public.catalog_cache (key, payload) values ('home:1', '{"n":${n}}')
    on conflict (key) do update set payload = excluded.payload`;
  await db.exec('set role service_role');
  await db.exec(save(1));
  await db.exec(save(2));
  assert.deepEqual((await db.query('select payload from public.catalog_cache')).rows, [{ payload: { n: 2 } }]);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`reset role; set role ${role}`);
    for (const sql of ['select * from public.catalog_cache', save(3), 'delete from public.catalog_cache']) {
      await assert.rejects(db.exec(sql), /permission denied/);
    }
  }
  await db.close();
});
