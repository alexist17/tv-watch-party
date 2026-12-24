import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CatalogPage, Title } from './catalog';
import { MEDAL_OVERHANG } from './Medal';
import { ShelfCard } from './ShelfCard';
import { colors } from './theme';
import { useTitlePages } from './useTitlePages';
import type { WatchlistButton } from './useWatchlistButton';

type Props = {
  heading: string;
  note?: string;
  first?: CatalogPage; // la première page, si on l'a déjà
  load: (page: number) => Promise<CatalogPage>; // doit rester la même fonction d'un affichage à l'autre
  ranked?: boolean;
  watchlist: WatchlistButton | null;
  onOpen: (title: Title) => void;
};

const WIDTH = 116;
const GAP = 12;

// Une rangée de Découvrir, qui défile de gauche à droite et charge la suite.
export function TitleShelf({ heading, note, first, load, ranked, watchlist, onOpen }: Props) {
  const { titles, loading, error, retry, loadMore } = useTitlePages(load, first);
  return (
    <View style={s.shelf}>
      <Text style={s.heading} accessibilityRole="header">{heading}</Text>
      {note ? <Text style={s.note}>{note}</Text> : null}
      {titles.length === 0 ? (
        <View style={s.empty}>
          {loading ? <ActivityIndicator color={colors.accent} /> : error ? <Retry message={error} onPress={retry} /> : (
            <Text style={s.info}>Aucun titre avec ces filtres.</Text>
          )}
        </View>
      ) : (
        <FlatList horizontal data={titles} extraData={watchlist} keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false} style={[s.list, ranked && s.rankedList]} contentContainerStyle={[s.content, ranked && s.rankedContent]}
          initialNumToRender={4} maxToRenderPerBatch={6} windowSize={5}
          getItemLayout={(_, index) => ({ length: WIDTH + GAP, offset: 20 + (WIDTH + GAP) * index, index })}
          onEndReached={loadMore} onEndReachedThreshold={1.5}
          renderItem={({ item, index }) => (
            <View style={s.item}>
              <ShelfCard title={item} rank={ranked ? index + 1 : undefined} watchlist={watchlist} onPress={() => onOpen(item)} />
            </View>
          )}
          ListFooterComponent={loading ? (
            <View style={s.end}><ActivityIndicator color={colors.accent} /></View>
          ) : error ? (
            <View style={s.end}><Retry message={error} onPress={retry} /></View>
          ) : undefined} />
      )}
    </View>
  );
}

function Retry({ message, onPress }: { message: string; onPress: () => void }) {
  return (
    <>
      <Text style={s.info}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}><Text style={s.link}>Réessayer</Text></Pressable>
    </>
  );
}

const s = StyleSheet.create({
  shelf: { marginBottom: 22 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 4 },
  note: { color: colors.muted, fontSize: 13 },
  list: { marginHorizontal: -20, marginTop: 8 },
  content: { paddingHorizontal: 20 },
  // La liste coupe ce qui dépasse : on garde la place des médailles au-dessus.
  rankedList: { marginTop: 0 },
  rankedContent: { paddingTop: MEDAL_OVERHANG.top + 4 },
  item: { width: WIDTH, marginRight: GAP },
  empty: { minHeight: 90, alignItems: 'center', justifyContent: 'center', gap: 8 },
  end: { width: 150, height: 174, alignItems: 'center', justifyContent: 'center', gap: 8 },
  info: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  link: { color: colors.accent, fontSize: 15, fontWeight: '700' },
});
