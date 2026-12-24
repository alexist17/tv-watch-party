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

// Les titres des sections, à changer ici.
const SECTIONS = { earned: 'Gagnés', started: 'En cours', ideas: 'À débloquer' };
const MAX_IDEAS = 3;

export default function Badges() {
  const { data, error, reload } = useFocusLoad(fetchBadges);
  const badges = data ?? [];
  const earned = badges.filter((badge) => badge.earned.length > 0);
  // Ceux déjà commencés, du plus avancé au moins avancé, puis quelques idées :
  // jamais un long mur de badges vides.
  const started = badges.filter((badge) => badge.earned.length === 0 && badge.progress > 0)
    .sort((a, b) => percentOf(b.progress, b.goal ?? 0) - percentOf(a.progress, a.goal ?? 0));
  const ideas = badges.filter((badge) => badge.earned.length === 0 && badge.progress === 0).slice(0, MAX_IDEAS);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Succès</Text>
      {!data && !error ? <ActivityIndicator color={colors.accent} /> : null}
      <ScrollView contentContainerStyle={s.content}>
        {/* Si on a déjà une liste, elle reste affichée sous le message. */}
        {error ? <LoadError message={error} onRetry={reload} /> : null}
        <Section heading={SECTIONS.earned} badges={earned} />
        <Section heading={SECTIONS.started} badges={started} />
        <Section heading={SECTIONS.ideas} badges={ideas} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ heading, badges }: { heading: string; badges: Badge[] }) {
  if (badges.length === 0) return null;
  return (
    <>
      <Text style={s.heading} accessibilityRole="header">{heading}</Text>
      {badges.map((badge) => <BadgeCard key={badge.id} badge={badge} />)}
    </>
  );
}

function BadgeCard({ badge }: { badge: Badge }) {
  const last = badge.earned.at(-1);
  const won = last !== undefined;
  return (
    <View style={[s.card, won && s.won]}>
      <View style={[s.icon, won && s.wonIcon]}>
        <Ionicons name={iconOf(badge.icon)} size={24} color={won ? colors.text : colors.muted} />
      </View>
      <View style={s.text}>
        <Text style={s.name}>{badge.title}</Text>
        {last ? (
          <>
            <View style={s.tiers} accessible accessibilityLabel={`Paliers gagnés : ${badge.earned.map((tier) => tier.goal).join(', ')}`}>
              {badge.earned.map((tier) => (
                <View key={tier.goal} style={s.tier}>
                  <Ionicons name="checkmark" size={13} color={colors.text} />
                  <Text style={s.tierText}>{tier.goal}</Text>
                </View>
              ))}
            </View>
            <Text style={s.date}>Gagné le {formatDate(today(new Date(last.earned_at)))}</Text>
          </>
        ) : null}
        <Text style={s.info}>{won && badge.goal ? `Prochain palier : ${lowerFirst(badge.description)}` : badge.description}</Text>
        {badge.goal ? (
          <View style={s.progress}>
            <View style={s.bar}>
              <ProgressBar thin percent={percentOf(badge.progress, badge.goal)} label={`Progression, ${badge.title}`} />
            </View>
            <Text style={s.count}>{badge.progress}/{badge.goal}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const lowerFirst = (text: string) => text.slice(0, 1).toLowerCase() + text.slice(1);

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
  tiers: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tier: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  tierText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  date: { color: colors.text, fontSize: 13, fontWeight: '700' },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  bar: { flex: 1 },
  count: { color: colors.muted, fontSize: 13, fontWeight: '700' },
});
