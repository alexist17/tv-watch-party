import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { readSearches, withoutSearch, withSearch, writeSearches } from './recentSearches';

export function useRecentSearches() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [searches, setSearches] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    setSearches([]);
    if (userId) readSearches(userId).then((found) => active && setSearches(found));
    return () => {
      active = false;
    };
  }, [userId]);

  function save(next: string[]) {
    setSearches(next);
    if (userId) writeSearches(userId, next);
  }

  return {
    searches,
    add: (text: string) => save(withSearch(searches, text)),
    remove: (text: string) => save(withoutSearch(searches, text)),
    clear: () => save([]),
  };
}
