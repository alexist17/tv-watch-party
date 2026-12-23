import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchCatalog, MEDIA_LABELS, yearOf, type Title } from '../../../lib/catalog';
import { Poster } from '../../../lib/Poster';
import { colors } from '../../../lib/theme';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';

export default function Discover() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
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
      const result = await fetchCatalog(query, nextPage);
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
  }, [query]);

  function loadMore() {
    if (!loading && !error && page > 0 && page < totalPages) load(page + 1);
  }

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <Text style={s.title}>Découvrir</Text>
      <TextInput style={s.input} placeholder="Rechercher un film, une série…" placeholderTextColor={colors.muted}
        value={input} onChangeText={setInput} maxLength={100} autoCorrect={false} returnKeyType="search"
        clearButtonMode="while-editing" accessibilityLabel="Rechercher un film ou une série" />
      <Text style={s.section}>{query ? `Résultats pour « ${query} »` : 'Populaires cette semaine'}</Text>

      <FlatList
        style={s.list}
        data={titles}
        keyExtractor={(item) => item.id}
        numColumns={3}
        columnWrapperStyle={s.row}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        renderItem={({ item }) => (
          <Pressable style={s.item} accessibilityRole="button"
            onPress={() => router.push({ pathname: '/title/[id]', params: { id: item.id } })}>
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
      <TmdbAttribution />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 14, fontSize: 16, borderWidth: 1, borderColor: colors.border },
  section: { color: colors.muted, fontSize: 15, fontWeight: '700', marginTop: 16, marginBottom: 12 },
  list: { flex: 1 },
  row: { gap: 12, marginBottom: 16 },
  item: { flex: 1, maxWidth: '31%' },
  itemTitle: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  itemInfo: { color: colors.muted, fontSize: 12, marginTop: 2 },
  footer: { paddingVertical: 20, alignItems: 'center', gap: 12 },
  message: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  retry: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 20 },
  retryText: { color: colors.text, fontWeight: '700' },
});
