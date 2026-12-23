import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDate, isAired } from './episodes';
import { LoadError } from './LoadError';
import { Poster } from './Poster';
import { percentOf, ProgressBar } from './ProgressBar';
import { fetchResume, type ResumeItem } from './resume';
import { colors } from './theme';

// "Reprendre" : les séries en cours, avec le prochain épisode à regarder.
export function ResumeSection({ userId }: { userId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<ResumeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (isActive: () => boolean) => {
      setError(null);
      fetchResume(userId)
        .then((found) => isActive() && setItems(found))
        .catch((e: Error) => isActive() && setError(e.message));
    },
    [userId],
  );

  // Rechargé à chaque retour sur l'accueil : un épisode a pu être vu entre-temps.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      load(() => active);
      return () => {
        active = false;
      };
    }, [load]),
  );

  return (
    <View style={s.section}>
      <Text style={s.heading}>Reprendre</Text>
      {items === null ? (
        error ? <LoadError message={error} onRetry={() => load(() => true)} /> : <ActivityIndicator color={colors.accent} />
      ) : items.length === 0 ? (
        <View style={s.empty}>
          <Text style={s.info}>Marquez un premier épisode comme vu : votre série apparaîtra ici.</Text>
          <Pressable style={s.button} accessibilityRole="button" onPress={() => router.navigate('/discover')}>
            <Text style={s.buttonText}>Trouver une série</Text>
          </Pressable>
        </View>
      ) : (
        items.map(({ title, next, done, total }) => {
          const percent = percentOf(done, total);
          return (
            <Pressable key={title.id} style={s.card} accessibilityRole="button"
              accessibilityLabel={`${title.title}, saison ${next.season_number}, épisode ${next.episode_number}, ${percent} % vu`}
              onPress={() => router.push({ pathname: '/episode/[id]', params: { id: next.id } })}>
              <View style={s.poster}><Poster title={title} size="w342" /></View>
              <View style={s.text}>
                <Text style={s.title} numberOfLines={1}>{title.title}</Text>
                <Text style={s.next} numberOfLines={2}>
                  S{next.season_number} É{next.episode_number} · {next.name}
                </Text>
                {!isAired(next) && next.air_date ? <Text style={s.info}>Sortie le {formatDate(next.air_date)}</Text> : null}
                <View style={s.progress}>
                  <View style={s.bar}><ProgressBar thin percent={percent} label={`Progression, ${title.title}`} /></View>
                  <Text style={s.percent}>{percent} %</Text>
                </View>
              </View>
            </Pressable>
          );
        })
      )}
    </View>
  );
}

const s = StyleSheet.create({
  section: { marginBottom: 14 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6, marginBottom: 12 },
  empty: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, gap: 14 },
  card: { flexDirection: 'row', gap: 14, backgroundColor: colors.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  poster: { width: 64 },
  text: { flex: 1, justifyContent: 'center', gap: 4 },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  next: { color: colors.text, fontSize: 14, lineHeight: 19 },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bar: { flex: 1 },
  percent: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  button: { borderWidth: 1, borderColor: colors.accent, borderRadius: 14, padding: 12, alignItems: 'center' },
  buttonText: { color: colors.text, fontWeight: '700' },
});
