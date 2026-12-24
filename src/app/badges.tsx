import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackButton } from '../../lib/BackButton';
import { fetchBadges, type Badge } from '../../lib/badges';
import { formatDate, today } from '../../lib/episodes';
import { LoadError } from '../../lib/LoadError';
import { percentOf, ProgressBar } from '../../lib/ProgressBar';
import { colors } from '../../lib/theme';
import { useFocusLoad } from '../../lib/useFocusLoad';

type IconName = ComponentProps<typeof Ionicons>['name'];
// Le nom de l'icône vient de la base : s'il est inconnu, on affiche un ruban.
const iconOf = (name: string) => (name in Ionicons.glyphMap ? name : 'ribbon') as IconName;

export default function Badges() {
  const { data, error, reload } = useFocusLoad(fetchBadges);
  const earned = (data ?? []).filter((badge) => badge.earned_at);
  const waiting = (data ?? []).filter((badge) => !badge.earned_at);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Succès</Text>
      {!data && !error ? <ActivityIndicator color={colors.accent} /> : null}
      <ScrollView contentContainerStyle={s.content}>
        {/* Si on a déjà une liste, elle reste affichée sous le message. */}
        {error ? <LoadError message={error} onRetry={reload} /> : null}
        {earned.length > 0 ? <Text style={s.heading} accessibilityRole="header">Gagnés ({earned.length})</Text> : null}
        {earned.map((badge) => <BadgeCard key={badge.id} badge={badge} />)}
        {waiting.length > 0 ? <Text style={s.heading} accessibilityRole="header">À gagner ({waiting.length})</Text> : null}
        {waiting.map((badge) => <BadgeCard key={badge.id} badge={badge} />)}
      </ScrollView>
    </SafeAreaView>
  );
}

function BadgeCard({ badge }: { badge: Badge }) {
  const won = badge.earned_at !== null;
  return (
    <View style={[s.card, won && s.won]}>
      <View style={[s.icon, won && s.wonIcon]}>
        <Ionicons name={iconOf(badge.icon)} size={24} color={won ? colors.text : colors.muted} />
      </View>
      <View style={s.text}>
        <Text style={s.name}>{badge.title}</Text>
        <Text style={s.info}>{badge.description}</Text>
        {badge.earned_at ? (
          <Text style={s.date}>Gagné le {formatDate(today(new Date(badge.earned_at)))}</Text>
        ) : (
          <View style={s.progress}>
            <View style={s.bar}>
              <ProgressBar thin percent={percentOf(badge.progress, badge.goal)} label={`Progression, ${badge.title}`} />
            </View>
            <Text style={s.count}>{badge.progress}/{badge.goal}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 6 },
  content: { paddingHorizontal: 20, paddingBottom: 20 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 14, marginBottom: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  won: { borderColor: colors.accent },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  wonIcon: { backgroundColor: colors.accent },
  text: { flex: 1, gap: 4 },
  name: { color: colors.text, fontSize: 16, fontWeight: '800' },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  date: { color: colors.text, fontSize: 13, fontWeight: '700' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bar: { flex: 1 },
  count: { color: colors.muted, fontSize: 13, fontWeight: '700' },
});
