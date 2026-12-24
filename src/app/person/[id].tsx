import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import { BackButton } from '../../../lib/BackButton';
import type { WatchStatus } from '../../../lib/catalog';
import { LoadError } from '../../../lib/LoadError';
import {
  BULK_LIMIT, bulkTrack, eligibleTitles, fetchFavorites, fetchFilmography, setFavorite, type BulkStatus, type Filmography,
} from '../../../lib/people';
import { PersonPhoto } from '../../../lib/PeopleRow';
import { ShelfCard } from '../../../lib/ShelfCard';
import { colors } from '../../../lib/theme';
import { TitleCard } from '../../../lib/TitleCard';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';
import { useAction } from '../../../lib/useAction';
import { useFocusLoad } from '../../../lib/useFocusLoad';
import { useMyStatuses } from '../../../lib/useWatchlistButton';

const MINE: Record<WatchStatus, string> = {
  watchlist: 'Dans ta watchlist', watching: 'En cours', completed: 'Vu', dropped: 'Abandonné',
};

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export default function PersonDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const { data, error, reload } = useFocusLoad(useCallback(() => fetchFilmography(id), [id]));
  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      {data && session ? <PersonView userId={session.user.id} {...data} />
        : error ? <LoadError message={error} onRetry={reload} />
        : <ActivityIndicator style={s.center} color={colors.accent} />}
    </SafeAreaView>
  );
}

function PersonView({ userId, person, titles, total }: Filmography & { userId: string }) {
  const router = useRouter();
  const { busy, run } = useAction();
  const { statuses, watchlist, ...list } = useMyStatuses(userId);
  const favorite = useFocusLoad(useCallback(async () =>
    (await fetchFavorites(userId)).some((other) => other.id === person.id), [userId, person.id]));
  const error = list.error ?? favorite.error;
  const reload = () => {
    list.reload();
    favorite.reload();
  };

  // L'action groupée en préparation, et les titres cochés.
  const [action, setAction] = useState<BulkStatus | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const choices = action && statuses ? eligibleTitles(titles, statuses, action) : [];

  function prepare(next: BulkStatus) {
    if (!statuses) return;
    const found = eligibleTitles(titles, statuses, next);
    if (found.length === 0) {
      Alert.alert('Rien à changer', next === 'watchlist' ? 'Tous ces titres sont déjà dans ta liste.' : 'Aucun autre film sorti à marquer comme vu.');
      return;
    }
    setPicked(new Set(found.slice(0, BULK_LIMIT).map((title) => title.id)));
    setAction(next);
  }

  function toggle(titleId: string) {
    const next = new Set(picked);
    if (!next.delete(titleId)) {
      if (next.size >= BULK_LIMIT) {
        Alert.alert('Limite atteinte', `${BULK_LIMIT} titres au maximum par action.`);
        return;
      }
      next.add(titleId);
    }
    setPicked(next);
  }

  function confirm() {
    if (!action) return;
    run(async () => {
      const changed = await bulkTrack(person.id, [...picked], action);
      setAction(null);
      list.reload();
      Alert.alert('C’est fait', action === 'watchlist'
        ? `${count(changed, 'titre ajouté', 'titres ajoutés')} à ta watchlist.`
        : `${count(changed, 'film marqué comme vu', 'films marqués comme vus')}.`);
    });
  }

  function toggleFavorite() {
    if (favorite.data === null) return;
    run(async () => {
      await setFavorite(userId, person.id, !favorite.data);
      favorite.reload();
    });
  }

  return (
    <>
      <FlatList
        data={action ? choices : titles}
        keyExtractor={(item) => item.id}
        numColumns={3}
        contentContainerStyle={s.list}
        columnWrapperStyle={s.row}
        ListHeaderComponent={action ? (
          <View style={s.intro}>
            <Text style={s.heading} accessibilityRole="header">
              {action === 'watchlist' ? 'Ajouter à ma watchlist' : 'Marquer comme vus'}
            </Text>
            <Text style={s.text}>
              Décoche ce que tu ne veux pas. {BULK_LIMIT} titres au maximum par action.
              {action === 'completed' ? ' Attention aux spoils : les discussions de ces films s’ouvriront.' : ''}
            </Text>
          </View>
        ) : (
          <>
            <View style={s.head}>
              <PersonPhoto person={person} size={110} />
              <Text style={s.name} accessibilityRole="header">{person.name}</Text>
              {favorite.data !== null ? (
                <Pressable style={[s.favorite, busy && s.disabled]} accessibilityRole="button" disabled={busy}
                  accessibilityState={{ selected: favorite.data }} onPress={toggleFavorite}>
                  <Ionicons name={favorite.data ? 'heart' : 'heart-outline'} size={22} color={favorite.data ? colors.bad : colors.text} />
                  <Text style={s.buttonText}>{favorite.data ? 'Dans tes préférés' : 'Ajouter à mes préférés'}</Text>
                </Pressable>
              ) : null}
            </View>
            {error ? <LoadError message={error} onRetry={reload} /> : null}
            {statuses && titles.length > 0 ? (
              <>
                <Pressable style={s.button} accessibilityRole="button" onPress={() => prepare('watchlist')}>
                  <Text style={s.buttonText}>Tout ajouter à ma watchlist</Text>
                </Pressable>
                <Pressable style={s.button} accessibilityRole="button" onPress={() => prepare('completed')}>
                  <Text style={s.buttonText}>Marquer comme vus</Text>
                </Pressable>
              </>
            ) : null}
            <Text style={[s.heading, s.intro]} accessibilityRole="header">Filmographie</Text>
            {total > titles.length ? <Text style={[s.text, s.intro]}>Ses {titles.length} titres les plus connus.</Text> : null}
          </>
        )}
        ListEmptyComponent={<Text style={s.text}>Aucun titre trouvé.</Text>}
        renderItem={({ item }) => {
          const status = statuses?.get(item.id);
          return (
            <View style={s.item}>
              {action ? (
                <TitleCard title={item} checked={picked.has(item.id)} onPress={() => toggle(item.id)} />
              ) : (
                <ShelfCard title={item} info={status && MINE[status]} watchlist={watchlist}
                  onPress={() => router.push({ pathname: '/title/[id]', params: { id: item.id } })} />
              )}
            </View>
          );
        }}
        ListFooterComponent={<TmdbAttribution />}
      />
      {action ? (
        <View style={s.bar}>
          <Pressable style={s.cancel} accessibilityRole="button" disabled={busy} onPress={() => setAction(null)}>
            <Text style={s.buttonText}>Annuler</Text>
          </Pressable>
          <Pressable style={[s.confirm, (busy || picked.size === 0) && s.disabled]} accessibilityRole="button"
            disabled={busy || picked.size === 0} onPress={confirm}>
            <Text style={s.buttonText}>
              {action === 'watchlist' ? `Ajouter ${count(picked.size, 'titre', 'titres')}` : `Marquer ${count(picked.size, 'film', 'films')}`}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 20 },
  head: { alignItems: 'center', gap: 12, marginBottom: 18 },
  name: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  favorite: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 22, paddingVertical: 10, paddingHorizontal: 18 },
  intro: { marginBottom: 14 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  row: { gap: 12, marginBottom: 16 },
  item: { flex: 1, maxWidth: '31%' },
  button: { borderWidth: 1, borderColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center', marginBottom: 14 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  bar: { flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  cancel: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  confirm: { flex: 1, backgroundColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center' },
});
