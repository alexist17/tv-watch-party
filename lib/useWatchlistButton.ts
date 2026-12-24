import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { addToWatchlist } from './catalog';
import { fetchStatuses } from './library';
import { useFocusLoad } from './useFocusLoad';

export type WatchlistButton = { has: (titleId: string) => boolean; add: (titleId: string) => void };

// Le petit « + » des affiches. null tant qu'on ne sait pas ce qui est déjà dans
// ma liste : le bouton reste caché plutôt que de se tromper.
export function useWatchlistButton(userId: string): WatchlistButton | null {
  const { data, reload } = useFocusLoad(useCallback(() => fetchStatuses(userId), [userId]));
  // Ajoutés à l'instant : la coche apparaît sans attendre la base.
  const [added, setAdded] = useState<string[]>([]);
  if (!data) return null;
  return {
    has: (titleId) => data.has(titleId) || added.includes(titleId),
    add: (titleId) => {
      setAdded((current) => [...current, titleId]);
      addToWatchlist(userId, titleId)
        .then(reload)
        .catch((e: Error) => Alert.alert('Oups', e.message))
        .finally(() => setAdded((current) => current.filter((id) => id !== titleId)));
    },
  };
}
