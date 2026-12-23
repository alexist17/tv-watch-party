import { StyleSheet, View } from 'react-native';
import { colors } from './theme';

// Pourcentage arrondi vers le bas : 100 % s'affiche seulement si tout est vu.
export function percentOf(done: number, total: number) {
  if (total <= 0 || done <= 0) return 0;
  return Math.min(100, Math.max(1, Math.floor((done / total) * 100)));
}

export function ProgressBar({ percent, label, thin }: { percent: number; label: string; thin?: boolean }) {
  return (
    <View style={[s.track, thin && s.thin]} accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}>
      <View style={[s.fill, { width: `${percent}%` }]} />
    </View>
  );
}

const s = StyleSheet.create({
  track: { height: 10, borderRadius: 5, backgroundColor: colors.border, overflow: 'hidden' },
  thin: { height: 5 },
  fill: { height: '100%', borderRadius: 5, backgroundColor: colors.accent },
});
