import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

// Charge des données à chaque retour sur l'écran. "load" doit venir de useCallback.
export function useFocusLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Numéro de la dernière demande : une réponse en retard est ignorée.
  const last = useRef(0);

  const reload = useCallback(() => {
    const request = ++last.current;
    setError(null);
    load()
      .then((found) => request === last.current && setData(found))
      .catch((e: Error) => request === last.current && setError(e.message));
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      reload();
      return () => {
        last.current++;
      };
    }, [reload]),
  );

  return { data, error, reload };
}
