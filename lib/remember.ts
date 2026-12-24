const ONE_HOUR = 60 * 60 * 1000;

// Les données de TMDB changent rarement : on les garde une heure en mémoire
// pour ne pas les redemander à chaque retour sur un écran.
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

export function remember<T>(name: string, load: () => Promise<T>): Promise<T> {
  const found = cache.get(name);
  if (found && Date.now() - found.at < ONE_HOUR) return found.value as Promise<T>;
  const value = load();
  cache.set(name, { at: Date.now(), value });
  value.catch(() => cache.delete(name)); // une erreur n'est pas gardée
  return value;
}

export function forget(name: string) {
  cache.delete(name);
}
