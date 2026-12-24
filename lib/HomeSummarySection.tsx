import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchHomeSummary } from './library';
import { LoadError } from './LoadError';
import { StatTiles } from './StatTiles';
import { colors } from './theme';
import { TitleCard } from './TitleCard';
import { useFocusLoad } from './useFocusLoad';

// L'accueil : quelques chiffres de la semaine et les derniers titres à voir.
export function HomeSummarySection({ userId }: { userId: string }) {
  const router = useRouter();
  const { data, error, reload } = useFocusLoad(useCallback(() => fetchHomeSummary(userId), [userId]));

  if (!data) return error ? <LoadError message={error} onRetry={reload} /> : <ActivityIndicator color={colors.accent} />;
  return (
    <View>
      <Text style={s.heading}>Tes 7 derniers jours</Text>
      <StatTiles tiles={[
        { label: data.films > 1 ? 'films vus' : 'film vu', value: String(data.films) },
        { label: data.episodes > 1 ? 'épisodes vus' : 'épisode vu', value: String(data.episodes) },
      ]} />
      <View style={s.row}>
        <Text style={[s.heading, s.flex]}>À voir{data.waiting ? ` (${data.waiting})` : ''}</Text>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/my-list')}>
          <Text style={s.link}>Ma liste</Text>
        </Pressable>
      </View>
      {data.titles.length === 0 ? (
        <Text style={s.info}>Ajoute un titre à ta watchlist depuis Découvrir : il apparaîtra ici.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.scroll} contentContainerStyle={s.content}>
          {data.titles.map((title) => (
            <View key={title.id} style={s.item}>
              <TitleCard title={title} onPress={() => router.push({ pathname: '/title/[id]', params: { id: title.id } })} />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  link: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  info: { color: colors.muted, fontSize: 15, lineHeight: 22, marginBottom: 14 },
  scroll: { marginHorizontal: -20, marginBottom: 14 },
  content: { gap: 12, paddingHorizontal: 20 },
  item: { width: 104 },
});
