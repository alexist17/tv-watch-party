import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import { BackButton } from '../../../lib/BackButton';
import {
  fetchEntry, fetchTitle, isSeries, MEDIA_LABELS, removeEntry, saveEntry, yearOf, type Title, type WatchEntry, type WatchStatus,
} from '../../../lib/catalog';
import { formatDate, today } from '../../../lib/episodes';
import { DiscussionScroll } from '../../../lib/DiscussionScroll';
import { LoadError } from '../../../lib/LoadError';
import { CastRow } from '../../../lib/PeopleRow';
import { Poster } from '../../../lib/Poster';
import { RatingPicker } from '../../../lib/RatingPicker';
import { SeriesSeasons } from '../../../lib/SeriesSeasons';
import { colors } from '../../../lib/theme';

const STATUS_LABELS = {
  watchlist: 'Dans ta watchlist',
  watching: 'En cours',
  completed: 'Vu',
  dropped: 'Abandonné',
};

export default function TitleDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const userId = session?.user.id;

  const [title, setTitle] = useState<Title | null>(null);
  const [entry, setEntry] = useState<WatchEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([fetchTitle(id), fetchEntry(userId, id)])
      .then(([foundTitle, foundEntry]) => {
        if (!active) return;
        setTitle(foundTitle);
        setEntry(foundEntry);
        if (!foundTitle) setError('Ce titre est introuvable.');
      })
      .catch((e: Error) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, userId, attempt]);

  // Voir un épisode peut changer le statut de la série : on le relit au retour.
  const refreshEntry = useCallback(() => {
    if (userId) fetchEntry(userId, id).then(setEntry).catch(() => {});
  }, [userId, id]);

  // Lance un enregistrement et bloque les boutons pendant ce temps.
  async function run(action: () => Promise<WatchEntry | null>) {
    setBusy(true);
    try {
      setEntry(await action());
    } catch (e) {
      Alert.alert('Oups', (e as Error).message);
    }
    setBusy(false);
  }

  function addToWatchlist() {
    if (userId) run(() => saveEntry(userId, id, { status: 'watchlist' }));
  }

  function markSeen() {
    if (userId) run(() => saveEntry(userId, id, { status: 'completed', completed_at: today() }));
  }

  function setStatus(status: WatchStatus) {
    if (userId) run(() => saveEntry(userId, id, { status }));
  }

  function rate(rating: number | null) {
    if (!userId) return;
    if (rating === null || entry?.status === 'completed') run(() => saveEntry(userId, id, { rating }));
    else run(() => saveEntry(userId, id, { rating, status: 'completed', completed_at: today() }));
  }

  function remove() {
    if (!entry) return;
    const confirmRemove = () => run(async () => { await removeEntry(entry.id); return null; });
    if (entry.status === 'watchlist' && entry.rating === null) {
      confirmRemove();
      return;
    }
    const message = title && isSeries(title)
      ? 'La série quittera ta liste. Tes épisodes vus et tes notes seront conservés.'
      : 'Ton suivi et ta note pour ce film seront supprimés.';
    Alert.alert('Retirer ce titre ?', message, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: confirmRemove },
    ]);
  }

  // Un film pas encore sorti ne peut être ni noté ni commenté.
  const upcomingFilm = !!title?.release_date && !isSeries(title) && title.release_date > today()
    && entry?.status !== 'completed';

  const series = !!title && isSeries(title);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />

      {loading ? (
        <ActivityIndicator style={s.center} color={colors.accent} />
      ) : error || !title ? (
        <LoadError message={error ?? ''} onRetry={() => setAttempt(attempt + 1)} />
      ) : (
        <DiscussionScroll
          discussion={isSeries(title) || upcomingFilm
            ? null
            : { kind: 'film', id, seen: entry?.status === 'completed', busy, onSeen: markSeen }}>
          <View style={s.poster}><Poster title={title} size="w500" /></View>
          <Text style={s.title}>{title.title}</Text>
          {title.original_title && title.original_title !== title.title ? (
            <Text style={s.original}>{title.original_title}</Text>
          ) : null}
          <Text style={s.info}>{[MEDIA_LABELS[title.media_type], yearOf(title)].filter(Boolean).join(' · ')}</Text>

          {entry ? (
            <View style={s.statusRow}>
              <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
              <Text style={s.status}>{series && entry.status === 'completed' ? 'Série terminée' : STATUS_LABELS[entry.status]}</Text>
              <Pressable accessibilityRole="button" disabled={busy} onPress={remove} hitSlop={10}>
                <Text style={s.remove}>Retirer</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable style={[s.button, busy && s.disabled]} accessibilityRole="button" disabled={busy}
              onPress={addToWatchlist}>
              <Text style={s.buttonText}>Ajouter à ma watchlist</Text>
            </Pressable>
          )}

          {series && entry && (entry.status === 'watchlist' || entry.status === 'watching') ? (
            <StatusButton label="J’ai terminé cette série" busy={busy} onPress={markSeen} />
          ) : null}
          {entry?.status === 'dropped' || (series && entry?.status === 'completed') ? (
            <StatusButton label={series ? 'Reprendre cette série' : 'Remettre dans ma watchlist'} busy={busy}
              onPress={() => setStatus(series ? 'watching' : 'watchlist')} />
          ) : null}
          {!isSeries(title) && !upcomingFilm && entry?.status !== 'completed' ? (
            <StatusButton label="J’ai vu ce film" busy={busy} onPress={markSeen} />
          ) : null}

          {entry && !upcomingFilm && (entry.status === 'watchlist' || entry.status === 'watching') ? (
            <StatusButton label="Abandonner" quiet busy={busy} onPress={() => setStatus('dropped')} />
          ) : null}

          {isSeries(title) ? (
            <SeriesSeasons titleId={id} onFocus={refreshEntry} />
          ) : upcomingFilm ? (
            <View style={s.card}>
              <Text style={s.text}>
                Sortie prévue le {formatDate(title.release_date!)}. Tu pourras noter ce film et en discuter après sa sortie.
              </Text>
            </View>
          ) : (
            <RatingPicker label="Note ce film" hint="Noter un film le marque comme vu."
              value={entry?.rating ?? null} disabled={busy} onChange={rate} />
          )}

          <View style={s.card}>
            <Text style={s.cardTitle}>Résumé</Text>
            <Text style={s.text}>{title.overview ?? 'Pas de résumé disponible en français.'}</Text>
          </View>
          <CastRow titleId={id} />
        </DiscussionScroll>
      )}
    </SafeAreaView>
  );
}

function StatusButton({ label, busy, quiet, onPress }: { label: string; busy: boolean; quiet?: boolean; onPress: () => void }) {
  return (
    <Pressable style={[s.seenButton, quiet && s.quiet, busy && s.disabled]} accessibilityRole="button" disabled={busy} onPress={onPress}>
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1 },
  poster: { width: 190, alignSelf: 'center', marginBottom: 18 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  original: { color: colors.muted, fontSize: 14, fontStyle: 'italic', textAlign: 'center', marginTop: 4 },
  info: { color: colors.muted, fontSize: 15, textAlign: 'center', marginTop: 6, marginBottom: 18 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center', marginBottom: 14 },
  seenButton: { borderWidth: 1, borderColor: colors.accent, borderRadius: 14, padding: 15, alignItems: 'center', marginBottom: 14 },
  quiet: { borderColor: colors.border },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  status: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  remove: { color: colors.muted, fontSize: 15, textDecorationLine: 'underline' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
});
