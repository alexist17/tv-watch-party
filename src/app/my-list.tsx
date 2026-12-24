import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../lib/auth';
import { BackButton } from '../../lib/BackButton';
import { isSeries, type WatchStatus } from '../../lib/catalog';
import { FilterRow } from '../../lib/FilterRow';
import { fetchLibrary, type LibraryItem } from '../../lib/library';
import { LoadError } from '../../lib/LoadError';
import { colors } from '../../lib/theme';
import { TitleCard } from '../../lib/TitleCard';
import { useFocusLoad } from '../../lib/useFocusLoad';

const STATUSES: { value: WatchStatus; label: string; empty: string }[] = [
  { value: 'watchlist', label: 'À voir', empty: 'Rien à voir pour l’instant. Ajoute des titres depuis Découvrir.' },
  { value: 'watching', label: 'En cours', empty: 'Aucune série en cours. Marque un premier épisode comme vu.' },
  { value: 'completed', label: 'Vus', empty: 'Tes films vus et tes séries terminées apparaîtront ici.' },
  { value: 'dropped', label: 'Abandonnés', empty: 'Aucun titre abandonné.' },
];

type Kind = 'all' | 'film' | 'series';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'Tout' }, { value: 'film', label: 'Films' }, { value: 'series', label: 'Séries' },
];

type Sort = 'recent' | 'name' | 'rating';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'recent', label: 'Récents' }, { value: 'name', label: 'De A à Z' }, { value: 'rating', label: 'Ma note' },
];
const COMPARE: Record<Sort, (a: LibraryItem, b: LibraryItem) => number> = {
  recent: () => 0, // déjà dans cet ordre
  name: (a, b) => a.title.title.localeCompare(b.title.title, 'fr'),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
};

export default function MyList() {
  const { session } = useAuth();
  return session ? <Library userId={session.user.id} /> : null;
}

function Library({ userId }: { userId: string }) {
  const router = useRouter();
  const { data, error, reload } = useFocusLoad(useCallback(() => fetchLibrary(userId), [userId]));
  const [status, setStatus] = useState<WatchStatus>('watchlist');
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('recent');

  const ofKind = (data ?? []).filter((item) => kind === 'all' || isSeries(item.title) === (kind === 'series'));
  const shown = ofKind.filter((item) => item.status === status).sort(COMPARE[sort]);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Ma liste</Text>
      {!data ? (
        error ? <LoadError message={error} onRetry={reload} /> : <ActivityIndicator color={colors.accent} />
      ) : (
        <>
          <View style={s.filters}>
            <FilterRow label="Statut" value={status} onChange={setStatus}
              choices={STATUSES.map(({ value, label }) => ({
                value, label: `${label} (${ofKind.filter((item) => item.status === value).length})`,
              }))} />
            <FilterRow label="Type" choices={KINDS} value={kind} onChange={setKind} />
            <FilterRow label="Tri" choices={SORTS} value={sort} onChange={setSort} />
          </View>
          <FlatList data={shown} keyExtractor={(item) => item.id} numColumns={3}
            contentContainerStyle={s.list} columnWrapperStyle={s.row}
            ListEmptyComponent={<Text style={s.text}>{STATUSES.find((x) => x.value === status)?.empty}</Text>}
            renderItem={({ item }) => (
              <View style={s.item}>
                <TitleCard title={item.title} info={item.rating === null ? undefined : `Ma note : ${item.rating}/10`}
                  onPress={() => router.push({ pathname: '/title/[id]', params: { id: item.title.id } })} />
              </View>
            )} />
        </>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 14 },
  filters: { paddingHorizontal: 20, marginBottom: 8 },
  list: { paddingHorizontal: 20, paddingBottom: 20 },
  row: { gap: 12, marginBottom: 16 },
  item: { flex: 1, maxWidth: '31%' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
});
