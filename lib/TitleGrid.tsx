import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchCatalog, type Title } from './catalog';
import { describeFilters, type DiscoverFilters } from './discoverFilters';
import { ShelfCard } from './ShelfCard';
import { colors } from './theme';
import { useTitlePages } from './useTitlePages';
import type { WatchlistButton } from './useWatchlistButton';

type Props = { query: string; filters: DiscoverFilters; watchlist: WatchlistButton | null; onOpen: (title: Title) => void };

// Une grille : les résultats d'une recherche, ou un type choisi dans les filtres.
// L'écran lui donne une clé qui change avec la recherche et les filtres.
export function TitleGrid({ query, filters, watchlist, onOpen }: Props) {
  const [load] = useState(() => (page: number) => fetchCatalog(query, filters, page));
  const { titles, loading, error, retry, loadMore } = useTitlePages(load);
  const details = describeFilters(filters, !!query);
  return (
    <FlatList
      style={s.list}
      contentContainerStyle={s.content}
      data={titles}
      extraData={watchlist}
      keyExtractor={(item) => item.id}
      numColumns={3}
      columnWrapperStyle={s.row}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onEndReached={loadMore}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <Text style={s.heading}>{[query && `Résultats pour « ${query} »`, details].filter(Boolean).join(' · ')}</Text>
      }
      renderItem={({ item }) => (
        <View style={s.item}><ShelfCard title={item} watchlist={watchlist} onPress={() => onOpen(item)} /></View>
      )}
      ListFooterComponent={
        <View style={s.footer}>
          {loading ? (
            <ActivityIndicator color={colors.accent} />
          ) : error ? (
            <>
              <Text style={s.message}>{error}</Text>
              <Pressable style={s.retry} accessibilityRole="button" onPress={retry}>
                <Text style={s.retryText}>Réessayer</Text>
              </Pressable>
            </>
          ) : titles.length === 0 ? (
            <Text style={s.message}>{details ? 'Aucun titre trouvé avec ces filtres.' : 'Aucun titre trouvé.'}</Text>
          ) : null}
        </View>
      }
    />
  );
}

const s = StyleSheet.create({
  // La liste touche les bords de l'écran.
  list: { flex: 1, marginHorizontal: -20 },
  content: { paddingHorizontal: 20 },
  heading: { color: colors.muted, fontSize: 15, fontWeight: '700', marginTop: 16, marginBottom: 12 },
  row: { gap: 12, marginBottom: 16 },
  item: { flex: 1, maxWidth: '31%' },
  footer: { paddingVertical: 20, alignItems: 'center', gap: 12 },
  message: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  retry: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 20 },
  retryText: { color: colors.text, fontWeight: '700' },
});
