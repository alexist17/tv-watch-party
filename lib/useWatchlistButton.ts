import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { addToWatchlist } from './catalog';
import { fetchStatuses } from './library';
import { useFocusLoad } from './useFocusLoad';

export type WatchlistButton = { has: (titleId: string) => boolean; add: (titleId: string) => void };

// Le petit « + » des affiches, avec mes statuts. "watchlist" est null tant qu'on ne sait
// pas ce qui est déjà dans ma liste : le bouton reste caché plutôt que de se tromper.
export function useMyStatuses(userId: string) {
  const { data: statuses, error, reload } = useFocusLoad(useCallback(() => fetchStatuses(userId), [userId]));
  // Ajoutés à l'instant : la coche apparaît sans attendre la base.
  const [added, setAdded] = useState<string[]>([]);
  const watchlist: WatchlistButton | null = statuses && {
    has: (titleId) => statuses.has(titleId) || added.includes(titleId),
    add: (titleId) => {
      setAdded((current) => [...current, titleId]);
      addToWatchlist(userId, titleId)
        .then(reload)
        .catch((e: Error) => Alert.alert('Oups', e.message))
        .finally(() => setAdded((current) => current.filter((id) => id !== titleId)));
    },
  };
  return { statuses, watchlist, error, reload };
}

export const useWatchlistButton = (userId: string) => useMyStatuses(userId).watchlist;
