// L'ordre réel de lancement des fichiers SQL. Il suit les noms, sauf le 09c :
// il se lance après le 09f, et avant le 09h.
import { readdirSync } from 'node:fs';

const LATE = '09c_acteurs.sql';
const names = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
export const files = names.filter((name) => name !== LATE);
files.splice(files.findIndex((name) => name > '09f_z'), 0, LATE);

// Les fichiers lancés avant celui-ci, par exemple filesBefore('09d').
export const filesBefore = (prefix) => files.slice(0, files.findIndex((name) => name.startsWith(prefix)));
