import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import type { Title } from '../../../lib/catalog';
import { countFilters, NO_FILTERS } from '../../../lib/discoverFilters';
import { DiscoverShelves } from '../../../lib/DiscoverShelves';
import { FilterSheet } from '../../../lib/FilterSheet';
import { RecentSearchList } from '../../../lib/RecentSearchList';
import { colors } from '../../../lib/theme';
import { TitleGrid } from '../../../lib/TitleGrid';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';
import { useRecentSearches } from '../../../lib/useRecentSearches';
import { useWatchlistButton } from '../../../lib/useWatchlistButton';

export default function Discover() {
  const { session } = useAuth();
  return session ? <DiscoverView userId={session.user.id} /> : null;
}

function DiscoverView({ userId }: { userId: string }) {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sheet, setSheet] = useState(false);
  // Vrai dès qu'on touche la barre de recherche, jusqu'à « Annuler ».
  const [searching, setSearching] = useState(false);
  const recent = useRecentSearches();
  const watchlist = useWatchlistButton(userId);
  const active = countFilters(filters);

  // On attend une petite pause dans la frappe avant de chercher.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 400);
    return () => clearTimeout(timer);
  }, [input]);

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
        <Pressable style={[s.filters, active > 0 && s.filtersOn]} accessibilityRole="button"
          accessibilityLabel={active > 0 ? `Filtres, ${active} actif${active > 1 ? 's' : ''}` : 'Filtres'}
          onPress={() => { Keyboard.dismiss(); setSheet(true); }}>
          <Ionicons name="options-outline" size={22} color={colors.text} />
          {active > 0 ? <Text style={s.count}>{active}</Text> : null}
        </Pressable>
      </View>
      {active > 0 ? (
        <Pressable style={s.reset} accessibilityRole="button" onPress={() => setFilters(NO_FILTERS)} hitSlop={8}>
          <Text style={s.link}>Effacer les filtres</Text>
        </Pressable>
      ) : null}

      {searching && !input && recent.searches.length > 0 ? (
        <RecentSearchList searches={recent.searches} onPick={submit} onRemove={recent.remove} onClear={recent.clear} />
      ) : query || filters.type !== 'all' ? (
        <TitleGrid key={JSON.stringify([query, filters])} query={query} filters={filters} watchlist={watchlist} onOpen={open} />
      ) : (
        <DiscoverShelves userId={userId} filters={filters} watchlist={watchlist} onOpen={open} />
      )}
      <TmdbAttribution />

      {sheet ? (
        <FilterSheet filters={filters} searching={!!query} onClose={() => setSheet(false)}
          onApply={(next) => { setFilters(next); setSheet(false); }} />
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { flex: 1, minWidth: 0, backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 14, fontSize: 16, borderWidth: 1, borderColor: colors.border },
  link: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  filters: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 50, minHeight: 50, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  filtersOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  count: { color: colors.text, fontSize: 16, fontWeight: '800' },
  reset: { alignSelf: 'flex-end', marginTop: 12 },
});
