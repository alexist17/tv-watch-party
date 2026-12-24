import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../../lib/auth';
import { BackButton } from '../../../../lib/BackButton';
import {
  fetchEpisodes, fetchSeasonStats, formatAverage, formatDate, isAired, watchEpisodes, type Episode, type EpisodeStats,
} from '../../../../lib/episodes';
import { LoadError } from '../../../../lib/LoadError';
import { colors } from '../../../../lib/theme';
import { TmdbAttribution } from '../../../../lib/TmdbAttribution';

const HIGHLIGHT_MS = 3000; // durée de la mise en évidence

export default function SeasonScreen() {
  // episode : l'épisode à montrer en arrivant, depuis « Mon historique ».
  const { titleId, season, name, episode: wanted } = useLocalSearchParams<{
    titleId: string; season: string; name?: string; episode?: string;
  }>();
  const seasonNumber = Number(season);
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;

  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [stats, setStats] = useState<Map<string, EpisodeStats>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const list = useRef<FlatList<Episode>>(null);
  const [lit, setLit] = useState(wanted);

  const loadStats = useCallback(async () => {
    const found = await fetchSeasonStats(titleId, seasonNumber);
    setStats(new Map(found.map((item) => [item.episode_id, item])));
  }, [titleId, seasonNumber]);

  // Les notes sont lues après les épisodes, car la première visite les crée.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    setError(null);
    fetchEpisodes(titleId, seasonNumber)
      .then(async (found) => {
        // L'épisode n'existe plus : on ouvre la fiche de la série à la place.
        if (wanted && !found.some((item) => item.id === wanted)) {
          if (active) router.replace({ pathname: '/title/[id]', params: { id: titleId } });
          return;
        }
        await loadStats();
        if (active) setEpisodes(found);
      })
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [titleId, seasonNumber, userId, attempt, loadStats, wanted, router]);

  // Va jusqu'à l'épisode demandé. Les lignes n'ont pas toutes la même hauteur : si la
  // sienne n'est pas encore dessinée, on s'en approche puis on recommence.
  const target = wanted && episodes ? episodes.findIndex((item) => item.id === wanted) : -1;
  const goTo = useCallback(() => {
    if (target > 0) list.current?.scrollToIndex({ index: target, viewPosition: 0.3, animated: true });
  }, [target]);
  useEffect(() => {
    if (target < 0) return;
    const start = setTimeout(goTo, 100);
    const end = setTimeout(() => setLit(undefined), HIGHLIGHT_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [target, goTo]);

  // Au retour d'un épisode, on rafraîchit les notes.
  useFocusEffect(
    useCallback(() => {
      loadStats().catch(() => {});
    }, [loadStats]),
  );

  const toWatch = (episodes ?? []).filter((e) => isAired(e) && !stats.get(e.id)?.watched);

  function watchAll() {
    Alert.alert('Toute la saison ?', `${toWatch.length} épisode(s) seront marqués comme vus.`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Confirmer',
        onPress: async () => {
          if (!userId) return;
          setBusy(true);
          try {
            await watchEpisodes(userId, toWatch.map((e) => e.id));
            await loadStats();
          } catch (e) {
            Alert.alert('Oups', (e as Error).message);
          }
          setBusy(false);
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>{name || `Saison ${season}`}</Text>
      {error ? (
        <LoadError message={error} onRetry={() => setAttempt(attempt + 1)} />
      ) : !episodes ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : (
        <FlatList
          ref={list}
          data={episodes}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
            setTimeout(goTo, 100);
          }}
          keyExtractor={(item) => item.id}
          contentContainerStyle={s.list}
          ListHeaderComponent={
            toWatch.length > 0 ? (
              <Pressable style={[s.button, busy && s.disabled]} accessibilityRole="button" disabled={busy} onPress={watchAll}>
                <Text style={s.buttonText}>J’ai vu toute la saison</Text>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={<Text style={s.info}>Aucun épisode disponible pour le moment.</Text>}
          ListFooterComponent={
            <>
              {wanted ? (
                <Pressable style={s.button} accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/title/[id]', params: { id: titleId } })}>
                  <Text style={s.buttonText}>Voir la fiche de la série</Text>
                </Pressable>
              ) : null}
              <TmdbAttribution />
            </>
          }
          renderItem={({ item }) => {
            const own = stats.get(item.id);
            const details = [
              isAired(item) ? null : item.air_date && `Sortie le ${formatDate(item.air_date)}`,
              own?.my_rating ? `Ta note : ${own.my_rating}/10` : null,
              own?.average != null ? `Communauté : ${formatAverage(own.average)}` : null,
            ].filter(Boolean);
            return (
              <Pressable style={[s.episode, item.id === lit && s.lit]} accessibilityRole="button"
                accessibilityLabel={`Épisode ${item.episode_number}, ${item.name}${own?.watched ? ', vu' : ''}`}
                onPress={() => router.push({ pathname: '/episode/[id]', params: { id: item.id } })}>
                <Text style={s.number}>{item.episode_number}</Text>
                <View style={s.episodeText}>
                  <Text style={s.name} numberOfLines={2}>{item.name}</Text>
                  {details.length > 0 ? <Text style={s.info}>{details.join(' · ')}</Text> : null}
                </View>
                <Ionicons name={own?.watched ? 'checkmark-circle' : 'chevron-forward'} size={22}
                  color={own?.watched ? colors.accent : colors.muted} />
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 14 },
  loading: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 20 },
  button: { borderWidth: 1, borderColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center', marginBottom: 14 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  episode: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  lit: { borderColor: colors.accent, backgroundColor: colors.border },
  number: { color: colors.muted, fontSize: 18, fontWeight: '800', minWidth: 26, textAlign: 'center' },
  episodeText: { flex: 1, gap: 3 },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  info: { color: colors.muted, fontSize: 13 },
});
