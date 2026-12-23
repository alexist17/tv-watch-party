import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import {
  fetchEntry, fetchTitle, MEDIA_LABELS, removeEntry, saveEntry, yearOf, type Title, type WatchEntry,
} from '../../../lib/catalog';
import { Poster } from '../../../lib/Poster';
import { colors } from '../../../lib/theme';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';

const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const STATUS_LABELS = {
  watchlist: 'Dans votre watchlist',
  watching: 'En cours',
  completed: 'Vu',
  dropped: 'Abandonné',
};

// Date du jour sur le téléphone, au format attendu par la base (AAAA-MM-JJ).
function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export default function TitleDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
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

  function rate(value: number) {
    if (!userId) return;
    if (entry?.rating === value) run(() => saveEntry(userId, id, { rating: null }));
    else if (entry?.status === 'completed') run(() => saveEntry(userId, id, { rating: value }));
    else run(() => saveEntry(userId, id, { rating: value, status: 'completed', completed_at: today() }));
  }

  function remove() {
    if (!entry) return;
    const confirmRemove = () => run(async () => { await removeEntry(entry.id); return null; });
    if (entry.status === 'watchlist' && entry.rating === null) {
      confirmRemove();
      return;
    }
    Alert.alert('Retirer ce titre ?', 'Votre suivi et votre note pour ce titre seront supprimés.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: confirmRemove },
    ]);
  }

  return (
    <SafeAreaView style={s.container}>
      <Pressable style={s.back} accessibilityRole="button" hitSlop={10}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))}>
        <Ionicons name="chevron-back" size={22} color={colors.text} />
        <Text style={s.backText}>Retour</Text>
      </Pressable>

      {loading ? (
        <ActivityIndicator style={s.center} color={colors.accent} />
      ) : error || !title ? (
        <View style={s.center}>
          <Text style={s.text}>{error}</Text>
          <Pressable style={s.outlineButton} accessibilityRole="button" onPress={() => setAttempt(attempt + 1)}>
            <Text style={s.buttonText}>Réessayer</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.poster}><Poster title={title} size="w500" /></View>
          <Text style={s.title}>{title.title}</Text>
          {title.original_title && title.original_title !== title.title ? (
            <Text style={s.original}>{title.original_title}</Text>
          ) : null}
          <Text style={s.info}>{[MEDIA_LABELS[title.media_type], yearOf(title)].filter(Boolean).join(' · ')}</Text>

          {entry ? (
            <View style={s.statusRow}>
              <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
              <Text style={s.status}>{STATUS_LABELS[entry.status]}</Text>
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

          <View style={s.card}>
            <Text style={s.cardTitle}>{entry?.rating ? `Votre note : ${entry.rating}/10` : 'Notez ce titre'}</Text>
            <View style={s.ratings}>
              {RATINGS.map((value) => {
                const selected = entry?.rating === value;
                return (
                  <Pressable key={value} disabled={busy} onPress={() => rate(value)}
                    style={[s.rating, selected && s.ratingSelected, busy && s.disabled]}
                    accessibilityRole="button" accessibilityState={{ selected }}
                    accessibilityLabel={`Noter ${value} sur 10`}>
                    <Text style={s.ratingText}>{value}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={s.hint}>
              {entry?.rating ? 'Touchez à nouveau votre note pour l’effacer.' : 'Noter un titre le marque comme vu.'}
            </Text>
          </View>

          <View style={s.card}>
            <Text style={s.cardTitle}>Résumé</Text>
            <Text style={s.text}>{title.overview ?? 'Pas de résumé disponible en français.'}</Text>
          </View>
          <TmdbAttribution />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10 },
  backText: { color: colors.text, fontSize: 16 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 16 },
  content: { padding: 20, paddingTop: 4 },
  poster: { width: 190, alignSelf: 'center', marginBottom: 18 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  original: { color: colors.muted, fontSize: 14, fontStyle: 'italic', textAlign: 'center', marginTop: 4 },
  info: { color: colors.muted, fontSize: 15, textAlign: 'center', marginTop: 6, marginBottom: 18 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center', marginBottom: 14 },
  outlineButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 20 },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  status: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  remove: { color: colors.muted, fontSize: 15, textDecorationLine: 'underline' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  ratings: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rating: { flexBasis: '17%', flexGrow: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center', backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  ratingSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  ratingText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 13, marginTop: 12 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
});
