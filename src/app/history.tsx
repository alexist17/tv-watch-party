import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../lib/auth';
import { BackButton } from '../../lib/BackButton';
import { formatDate, today } from '../../lib/episodes';
import { fetchHistory, type HistoryItem } from '../../lib/library';
import { LoadError } from '../../lib/LoadError';
import { Poster } from '../../lib/Poster';
import { colors } from '../../lib/theme';
import { useFocusLoad } from '../../lib/useFocusLoad';

const STEP = 100;

function dayLabel(day: string) {
  if (!day) return 'Date inconnue';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === today()) return 'Aujourd’hui';
  if (day === today(yesterday)) return 'Hier';
  return formatDate(day);
}

function describe({ episodes, rating }: HistoryItem) {
  if (episodes.length > 1) {
    const [first, last] = [episodes[0], episodes[episodes.length - 1]];
    return `${episodes.length} épisodes, de S${first.season_number} É${first.episode_number} à S${last.season_number} É${last.episode_number}`;
  }
  const [episode] = episodes;
  return [
    episode ? `S${episode.season_number} É${episode.episode_number} · ${episode.name}` : 'Film',
    rating === null ? null : `Ma note : ${rating}/10`,
  ].filter(Boolean).join(' · ');
}

export default function HistoryScreen() {
  const { session } = useAuth();
  return session ? <HistoryView userId={session.user.id} /> : null;
}

function HistoryView({ userId }: { userId: string }) {
  const router = useRouter();
  const [limit, setLimit] = useState(STEP);
  const { data, error, reload } = useFocusLoad(useCallback(() => fetchHistory(userId, limit), [userId, limit]));

  function open({ title, episodes }: HistoryItem) {
    // Plusieurs épisodes le même jour : on ouvre sur le dernier.
    const episode = episodes.at(-1);
    if (episode) {
      router.push({
        pathname: '/season/[titleId]/[season]',
        params: { titleId: title.id, season: String(episode.season_number), episode: episode.id },
      });
    } else router.push({ pathname: '/title/[id]', params: { id: title.id } });
  }

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Mon historique</Text>
      {!data ? (
        error ? <LoadError message={error} onRetry={reload} /> : <ActivityIndicator color={colors.accent} />
      ) : (
        <SectionList
          sections={data.days}
          keyExtractor={(item) => item.key}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={s.list}
          ListEmptyComponent={<Text style={s.info}>Tes films et tes épisodes vus apparaîtront ici, jour par jour.</Text>}
          renderSectionHeader={({ section }) => (
            <Text style={s.day} accessibilityRole="header">{dayLabel(section.day)}</Text>
          )}
          renderItem={({ item }) => (
            <Pressable style={s.card} accessibilityRole="button" onPress={() => open(item)}>
              <View style={s.poster}><Poster title={item.title} size="w342" /></View>
              <View style={s.text}>
                <Text style={s.name} numberOfLines={2}>{item.title.title}</Text>
                <Text style={s.info} numberOfLines={2}>{describe(item)}</Text>
              </View>
            </Pressable>
          )}
          ListFooterComponent={error ? (
            <LoadError message={error} onRetry={reload} />
          ) : data.hasMore ? (
            <Pressable style={s.more} accessibilityRole="button" onPress={() => setLimit(limit + STEP)}>
              <Text style={s.moreText}>Voir plus</Text>
            </Pressable>
          ) : undefined}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 6 },
  list: { paddingHorizontal: 20, paddingBottom: 20 },
  day: { color: colors.muted, fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 10 },
  card: { flexDirection: 'row', gap: 14, backgroundColor: colors.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  poster: { width: 48 },
  text: { flex: 1, justifyContent: 'center', gap: 4 },
  name: { color: colors.text, fontSize: 16, fontWeight: '800' },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  more: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center', marginTop: 8 },
  moreText: { color: colors.text, fontWeight: '700' },
});
