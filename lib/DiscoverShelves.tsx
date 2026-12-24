import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { fetchCatalog, fetchDiscoverHome, fetchRow, type CatalogPage, type DiscoverHome, type Title } from './catalog';
import { hasFilters, ROW_HEADINGS, ROW_TYPES, type DiscoverFilters } from './discoverFilters';
import { colors } from './theme';
import { TitleShelf } from './TitleShelf';
import type { WatchlistButton } from './useWatchlistButton';

type Props = { filters: DiscoverFilters; watchlist: WatchlistButton | null; onOpen: (title: Title) => void };

const nothing = async (): Promise<CatalogPage> => ({ titles: [], page: 1, total_pages: 1 });
const LOAD_ROW = Object.fromEntries(ROW_TYPES.map((type) => [type, (page: number) => fetchRow(type, page)]));

// Les rangées de Découvrir, l'une sous l'autre.
export function DiscoverShelves({ filters, watchlist, onOpen }: Props) {
  const filtered = hasFilters(filters);
  const [home, setHome] = useState<DiscoverHome | 'failed' | null>(null);

  useEffect(() => {
    let active = true;
    fetchDiscoverHome()
      .then((found) => active && setHome(found))
      .catch(() => active && setHome('failed'));
    return () => {
      active = false;
    };
  }, []);

  if (!filtered && !home) return <ActivityIndicator style={s.loading} color={colors.accent} />;
  return (
    <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      {/* TMDB ne filtre pas ses tendances : pas de classement si un filtre est actif. */}
      {!filtered && home && home !== 'failed' ? (
        <>
          <TitleShelf ranked heading="Populaire cette semaine" note="D’après l’intérêt des utilisateurs de TMDB"
            first={home.popular} load={nothing} watchlist={watchlist} onOpen={onOpen} />
          {home.rows.map(({ type, first }) => (
            <TitleShelf key={type} heading={ROW_HEADINGS[type]} first={first} load={LOAD_ROW[type]} watchlist={watchlist} onOpen={onOpen} />
          ))}
        </>
      ) : (
        // Avec des filtres, ou si l'accueil de Découvrir ne répond pas :
        // chaque rangée se charge toute seule.
        ROW_TYPES.map((type) => (
          <FilteredShelf key={`${type}:${JSON.stringify(filters)}`} type={type} filters={filters} watchlist={watchlist} onOpen={onOpen} />
        ))
      )}
    </ScrollView>
  );
}

function FilteredShelf({ type, filters, ...rest }: Props & { type: (typeof ROW_TYPES)[number] }) {
  // La clé change avec les filtres : cette fonction reste donc la même.
  const [load] = useState(() => (page: number) => fetchCatalog('', { ...filters, type }, page));
  return <TitleShelf heading={ROW_HEADINGS[type]} load={load} {...rest} />;
}

const s = StyleSheet.create({
  loading: { flex: 1 },
  scroll: { flex: 1, marginHorizontal: -20 },
  content: { paddingHorizontal: 20, paddingTop: 16 },
});
