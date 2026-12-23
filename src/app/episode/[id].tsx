import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import { BackButton } from '../../../lib/BackButton';
import {
  fetchEpisode, fetchSeasonStats, formatAverage, formatDate, isAired, saveEpisode, stillUrl, unwatchEpisode,
  type Episode, type EpisodeStats,
} from '../../../lib/episodes';
import { DiscussionScroll } from '../../../lib/DiscussionScroll';
import { LoadError } from '../../../lib/LoadError';
import { RatingPicker } from '../../../lib/RatingPicker';
import { colors } from '../../../lib/theme';

async function loadStats(episode: Episode) {
  const all = await fetchSeasonStats(episode.title_id, episode.season_number);
  return all.find((item) => item.episode_id === episode.id) ?? null;
}

export default function EpisodeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;

  const [episode, setEpisode] = useState<(Episode & { series: string }) | null>(null);
  const [stats, setStats] = useState<EpisodeStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setError(null);
    fetchEpisode(id)
      .then(async (found) => {
        if (!found) throw new Error('Cet épisode est introuvable.');
        const foundStats = await loadStats(found);
        if (!active) return;
        setStats(foundStats);
        setEpisode(found);
      })
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [id, userId, attempt]);

  // Enregistre, puis relit les notes pour mettre à jour la moyenne.
  async function run(action: () => Promise<void>) {
    if (!episode) return;
    setBusy(true);
    try {
      await action();
      setStats(await loadStats(episode));
    } catch (e) {
      Alert.alert('Oups', (e as Error).message);
    }
    setBusy(false);
  }

  function save(rating: number | null) {
    if (userId) run(() => saveEpisode(userId, id, rating));
  }

  function unwatch() {
    if (!userId) return;
    const confirm = () => run(() => unwatchEpisode(userId, id));
    if (!stats?.my_rating) {
      confirm();
      return;
    }
    Alert.alert('Retirer cet épisode ?', 'Votre note sera supprimée et la discussion sera de nouveau cachée.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: confirm },
    ]);
  }

  // Revient à la fiche de la série si elle est déjà ouverte, sinon l'ouvre à la place de l'épisode.
  function openSeries(titleId: string) {
    router.dismissTo({ pathname: '/title/[id]', params: { id: titleId } });
  }

  const still = episode && stillUrl(episode.still_path);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      {error ? (
        <LoadError message={error} onRetry={() => setAttempt(attempt + 1)} />
      ) : !episode ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : (
        <DiscussionScroll
          discussion={isAired(episode)
            ? { kind: 'episode', id, seen: !!stats?.watched, busy, onSeen: () => save(null) }
            : null}>
          {still ? <Image source={still} style={s.still} contentFit="cover" transition={200} accessible={false} /> : null}
          <Pressable style={({ pressed }) => [s.series, pressed && s.disabled]} accessibilityRole="link"
            accessibilityHint="Ouvre la fiche de la série" onPress={() => openSeries(episode.title_id)}>
            <Text style={s.seriesText}>{episode.series}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.accent} />
          </Pressable>
          <Text style={s.info}>Saison {episode.season_number}, épisode {episode.episode_number}</Text>
          <Text style={s.title}>{episode.name}</Text>
          <Text style={s.info}>
            {[
              episode.air_date && formatDate(episode.air_date),
              stats?.average != null
                ? `Communauté : ${formatAverage(stats.average)} (${stats.votes} note${stats.votes > 1 ? 's' : ''})`
                : 'Pas encore de note',
            ].filter(Boolean).join(' · ')}
          </Text>

          {!isAired(episode) ? (
            <View style={s.card}>
              <Text style={s.text}>Cet épisode n’est pas encore diffusé. Vous pourrez le noter après sa sortie.</Text>
            </View>
          ) : (
            <>
              {stats?.watched ? (
                <View style={[s.card, s.watched]}>
                  <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
                  <Text style={s.watchedText}>Épisode vu</Text>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={unwatch} hitSlop={10}>
                    <Text style={s.remove}>Retirer</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable style={[s.button, busy && s.disabled]} accessibilityRole="button" disabled={busy}
                  onPress={() => save(null)}>
                  <Text style={s.buttonText}>J’ai vu cet épisode</Text>
                </Pressable>
              )}
              <RatingPicker label="Notez cet épisode" hint="Noter un épisode le marque comme vu."
                value={stats?.my_rating ?? null} disabled={busy} onChange={save} />
            </>
          )}

          <View style={s.card}>
            <Text style={s.cardTitle}>Résumé</Text>
            <Text style={s.text}>{episode.overview ?? 'Pas de résumé disponible en français.'}</Text>
          </View>
        </DiscussionScroll>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loading: { flex: 1 },
  still: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16, marginBottom: 16, backgroundColor: colors.card },
  series: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: 44 },
  seriesText: { flexShrink: 1, color: colors.accent, fontSize: 16, fontWeight: '700' },
  title: { color: colors.text, fontSize: 24, fontWeight: '800', marginVertical: 6 },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 16, marginBottom: 14 },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  watched: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, padding: 16 },
  watchedText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  remove: { color: colors.muted, fontSize: 15, textDecorationLine: 'underline' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
});
