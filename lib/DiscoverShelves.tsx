import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchCatalog, fetchDiscoverHome, fetchForYou, fetchRow, type CatalogPage, type DiscoverHome, type Title } from './catalog';
import { hasFilters, ROW_HEADINGS, ROW_TYPES, type DiscoverFilters } from './discoverFilters';
import { colors } from './theme';
import { TitleShelf } from './TitleShelf';
import { useFocusLoad } from './useFocusLoad';
import type { WatchlistButton } from './useWatchlistButton';

type Props = { userId: string; filters: DiscoverFilters; watchlist: WatchlistButton | null; onOpen: (title: Title) => void };

const nothing = async (): Promise<CatalogPage> => ({ titles: [], page: 1, total_pages: 1 });
const LOAD_ROW = Object.fromEntries(ROW_TYPES.map((type) => [type, (page: number) => fetchRow(type, page)]));

// Les rangées de Découvrir, l'une sous l'autre.
export function DiscoverShelves({ userId, filters, watchlist, onOpen }: Props) {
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
          <ForYouShelf userId={userId} watchlist={watchlist} onOpen={onOpen} />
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

// « Pour toi ». Si elle ne se charge pas, la rangée ne s'affiche pas : le reste
// de l'écran marche sans elle.
function ForYouShelf({ userId, watchlist, onOpen }: Omit<Props, 'filters'>) {
  const { data } = useFocusLoad(useCallback(() => fetchForYou(userId), [userId]));
  if (!data || (data.rated && data.titles.length === 0)) return null;
  if (!data.rated) {
    return (
      <View style={s.hint}>
        <Text style={s.heading} accessibilityRole="header">Pour toi</Text>
        <Text style={s.info}>Note un film que tu aimes, marque ce que tu as vu ou choisis un acteur préféré : tes idées apparaîtront ici.</Text>
      </View>
    );
  }
  return (
    <TitleShelf key={data.titles[0].id + data.titles.length} heading="Pour toi" note="D’après tes notes, tes acteurs préférés et ce que tu as vu"
      first={{ titles: data.titles, page: 1, total_pages: 1 }} load={nothing} watchlist={watchlist} onOpen={onOpen} />
  );
}

function FilteredShelf({ type, filters, ...rest }: Omit<Props, 'userId'> & { type: (typeof ROW_TYPES)[number] }) {
  // La clé change avec les filtres : cette fonction reste donc la même.
  const [load] = useState(() => (page: number) => fetchCatalog('', { ...filters, type }, page));
  return <TitleShelf heading={ROW_HEADINGS[type]} load={load} {...rest} />;
}

const s = StyleSheet.create({
  loading: { flex: 1 },
  scroll: { flex: 1, marginHorizontal: -20 },
  content: { paddingHorizontal: 20, paddingTop: 16 },
  hint: { marginBottom: 22 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 4 },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
});
