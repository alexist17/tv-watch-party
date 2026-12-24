import { useCallback, useEffect, useRef, useState } from 'react';
import type { CatalogPage, Title } from './catalog';

const MAX_EMPTY = 3; // pages vides de suite avant de s'arrêter (recherche filtrée)

// Une liste de titres chargée page par page. "load" doit venir de useCallback :
// s'il change, la liste recommence. "first" évite de redemander la page 1.
export function useTitlePages(load: (page: number) => Promise<CatalogPage>, first?: CatalogPage) {
  const [titles, setTitles] = useState<Title[]>(first?.titles ?? []);
  const [loading, setLoading] = useState(!first);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(first ? first.total_pages > 1 : false);
  const next = useRef(first ? 2 : 1);
  // Numéro de la dernière demande : une réponse en retard est ignorée.
  const last = useRef(0);

  const fetchNext = useCallback(async () => {
    const request = ++last.current;
    setLoading(true);
    setError(null);
    try {
      for (let empty = 0; ; empty++) {
        const page = next.current;
        const found = await load(page);
        if (request !== last.current) return;
        next.current = page + 1;
        const hasMore = page < found.total_pages;
        if (found.titles.length === 0 && hasMore && empty < MAX_EMPTY) continue;
        setTitles((current) => {
          const known = new Set(page === 1 ? [] : current.map((title) => title.id));
          return [...(page === 1 ? [] : current), ...found.titles.filter((title) => !known.has(title.id))];
        });
        setMore(hasMore && found.titles.length > 0);
        break;
      }
    } catch (e) {
      if (request === last.current) setError((e as Error).message);
    }
    if (request === last.current) setLoading(false);
  }, [load]);

  useEffect(() => {
    if (!first) {
      next.current = 1;
      setTitles([]);
      setMore(false);
      fetchNext();
    }
    return () => {
      last.current++;
    };
  }, [fetchNext, first]);

  return { titles, loading, error, retry: fetchNext, loadMore: () => { if (more && !loading && !error) fetchNext(); } };
}
