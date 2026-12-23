import AsyncStorage from '@react-native-async-storage/async-storage';

// Les recherches récentes restent sur ce téléphone, séparées par compte.
const MAX_SEARCHES = 10;
const keyFor = (userId: string) => `recent-searches:${userId}`;

export async function readSearches(userId: string): Promise<string[]> {
  try {
    const saved: unknown = JSON.parse((await AsyncStorage.getItem(keyFor(userId))) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [];
  } catch {
    return []; // un historique illisible ne doit pas bloquer la recherche
  }
}

export function writeSearches(userId: string, searches: string[]) {
  const saving = searches.length
    ? AsyncStorage.setItem(keyFor(userId), JSON.stringify(searches))
    : AsyncStorage.removeItem(keyFor(userId));
  saving.catch(() => {});
}

export function withoutSearch(searches: string[], text: string) {
  return searches.filter((item) => item.toLowerCase() !== text.toLowerCase());
}

// La plus récente en premier, sans doublon.
export function withSearch(searches: string[], text: string) {
  return [text, ...withoutSearch(searches, text)].slice(0, MAX_SEARCHES);
}
