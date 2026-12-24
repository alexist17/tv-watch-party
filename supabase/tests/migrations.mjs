// L'ordre réel de lancement des fichiers SQL. Il suit les noms, sauf le 09c :
// il se lance après le 09f, et avant le 09h.
import { readdirSync } from 'node:fs';

const LATE = '09c_acteurs.sql';
const names = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
export const files = names.filter((name) => name !== LATE);
files.splice(files.findIndex((name) => name > '09f_z'), 0, LATE);

// Les fichiers lancés avant celui-ci, par exemple filesBefore('09d').
export const filesBefore = (prefix) => files.slice(0, files.findIndex((name) => name.startsWith(prefix)));


// Le jour du défi, dans une base de test : l'heure UTC avant le 09j, celle de Paris après.
export const TODAY = 'essai.today()';
export const TODAY_SQL = `create schema essai; grant usage on schema essai to public;
  create function essai.today() returns date language plpgsql stable as $$
  declare found date;
  begin
    if to_regprocedure('public.arena_day(timestamptz,text)') is null then return (now() at time zone 'utc')::date; end if;
    execute 'select public.arena_day()' into found;
    return found;
  end $$;`;
