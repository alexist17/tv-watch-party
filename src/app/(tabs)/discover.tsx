import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchCatalog, MEDIA_LABELS, yearOf, type Title } from '../../../lib/catalog';
import {
  describeFilters, genresFor, hasFilters, NO_FILTERS, SORT_CHOICES, TYPE_CHOICES, withType,
} from '../../../lib/discoverFilters';
import { FilterRow } from '../../../lib/FilterRow';
import { Poster } from '../../../lib/Poster';
import { RecentSearchList } from '../../../lib/RecentSearchList';
import { colors } from '../../../lib/theme';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';
import { useRecentSearches } from '../../../lib/useRecentSearches';

export default function Discover() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  // Vrai dès qu'on touche la barre de recherche, jusqu'à « Annuler ».
  const [searching, setSearching] = useState(false);
  const recent = useRecentSearches();
  const [titles, setTitles] = useState<Title[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Numéro de la dernière demande : une réponse en retard est ignorée.
  const lastRequest = useRef(0);

  // On attend une petite pause dans la frappe avant de chercher.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 400);
    return () => clearTimeout(timer);
  }, [input]);

  async function load(nextPage: number) {
    const request = ++lastRequest.current;
    setLoading(true);
    setError(null);
    if (nextPage === 1) setTitles([]);
    try {
      const result = await fetchCatalog(query, filters, nextPage);
      if (request !== lastRequest.current) return;
      setTitles((current) => {
        if (nextPage === 1) return result.titles;
        const known = new Set(current.map((t) => t.id));
        return [...current, ...result.titles.filter((t) => !known.has(t.id))];
      });
      setPage(nextPage);
      setTotalPages(result.total_pages);
    } catch (e) {
      if (request === lastRequest.current) setError((e as Error).message);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(1);
  }, [query, filters]);

  // On retient une recherche validée ou suivie d'un choix, pas chaque lettre tapée.
  function submit(text: string) {
    const search = text.trim();
    if (!search) return;
    setInput(search);
    setQuery(search);
    recent.add(search);
    Keyboard.dismiss();
  }

  function cancel() {
    setInput('');
    setQuery('');
    setSearching(false);
    Keyboard.dismiss();
  }

  function open(title: Title) {
    if (query) recent.add(query);
    router.push({ pathname: '/title/[id]', params: { id: title.id } });
  }

  function loadMore() {
    if (!loading && !error && page > 0 && page < totalPages) load(page + 1);
  }

  const genres = genresFor(filters.type);

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <Text style={s.title}>Découvrir</Text>
      <View style={s.searchRow}>
        <TextInput style={s.input} placeholder="Rechercher un film, une série…" placeholderTextColor={colors.muted}
          value={input} onChangeText={setInput} maxLength={100} autoCorrect={false} returnKeyType="search"
          clearButtonMode="while-editing" accessibilityLabel="Rechercher un film ou une série"
          onFocus={() => setSearching(true)} onSubmitEditing={() => submit(input)} />
        {searching ? (
          <Pressable accessibilityRole="button" onPress={cancel} hitSlop={12}>
            <Text style={s.link}>Annuler</Text>
          </Pressable>
        ) : null}
      </View>

      {searching && !input && recent.searches.length > 0 ? (
        <RecentSearchList searches={recent.searches} onPick={submit} onRemove={recent.remove} onClear={recent.clear} />
      ) : (
        <FlatList
          style={s.list}
          contentContainerStyle={s.listContent}
          data={titles}
          keyExtractor={(item) => item.id}
          numColumns={3}
          columnWrapperStyle={s.row}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
          ListHeaderComponent={
            <>
              {query ? null : (
                <View style={s.filters}>
                  <FilterRow label="Type" choices={TYPE_CHOICES} value={filters.type}
                    onChange={(type) => setFilters(withType(filters, type))} />
                  <FilterRow label="Tri" choices={SORT_CHOICES} value={filters.sort}
                    onChange={(sort) => setFilters({ ...filters, sort })} />
                  {genres.length > 0 ? (
                    <FilterRow label="Genre" choices={genres} value={filters.genre}
                      onChange={(genre) => setFilters({ ...filters, genre: genre === filters.genre ? null : genre })} />
                  ) : null}
                </View>
              )}
              <View style={s.sectionRow}>
                <Text style={s.section}>{query ? `Résultats pour « ${query} »` : describeFilters(filters)}</Text>
                {!query && hasFilters(filters) ? (
                  <Pressable accessibilityRole="button" onPress={() => setFilters(NO_FILTERS)} hitSlop={12}>
                    <Text style={s.link}>Effacer</Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          }
          renderItem={({ item }) => (
            <Pressable style={s.item} accessibilityRole="button" onPress={() => open(item)}>
              <Poster title={item} size="w342" />
              <Text style={s.itemTitle} numberOfLines={2}>{item.title}</Text>
              <Text style={s.itemInfo} numberOfLines={1}>
                {[MEDIA_LABELS[item.media_type], yearOf(item)].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
          )}
          ListFooterComponent={
            <View style={s.footer}>
              {loading ? (
                <ActivityIndicator color={colors.accent} />
              ) : error ? (
                <>
                  <Text style={s.message}>{error}</Text>
                  <Pressable style={s.retry} accessibilityRole="button"
                    onPress={() => load(titles.length ? page + 1 : 1)}>
                    <Text style={s.retryText}>Réessayer</Text>
                  </Pressable>
                </>
              ) : titles.length === 0 ? (
                <Text style={s.message}>Aucun titre trouvé.</Text>
              ) : null}
            </View>
          }
        />
      )}
      <TmdbAttribution />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { flex: 1, backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 14, fontSize: 16, borderWidth: 1, borderColor: colors.border },
  link: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  filters: { marginTop: 14 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, marginBottom: 12 },
  section: { flex: 1, color: colors.muted, fontSize: 15, fontWeight: '700' },
  // La liste touche les bords de l'écran, pour que les filtres défilent jusqu'au bout.
  list: { flex: 1, marginHorizontal: -20 },
  listContent: { paddingHorizontal: 20 },
  row: { gap: 12, marginBottom: 16 },
  item: { flex: 1, maxWidth: '31%' },
  itemTitle: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  itemInfo: { color: colors.muted, fontSize: 12, marginTop: 2 },
  footer: { paddingVertical: 20, alignItems: 'center', gap: 12 },
  message: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  retry: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 20 },
  retryText: { color: colors.text, fontWeight: '700' },
});
