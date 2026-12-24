import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { supabase } from '../supabase';
import { colors } from '../theme';
import { formatTime, type Summary } from './api';
import type { Game } from './games';

export function ChallengeSummary({ game, summary }: { game: Game; summary: Summary }) {
  const [streak, setStreak] = useState<number | null>(null);

  // La connexion du jour est déjà validée par le défi : ceci ne fait que lire la série.
  useEffect(() => {
    let active = true;
    supabase.rpc('checkin').then(({ data }) => {
      if (active && data) setStreak(data.streak);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <View style={s.score}>
        <Text style={s.points}>{summary.score}</Text>
        <Text style={s.text}>points sur 1000</Text>
        <Text style={s.details}>{summary.correct}/{summary.total} · {formatTime(summary.time_ms)}</Text>
        <Text style={s.xp}>+{summary.xp} XP</Text>
        {streak ? <Text style={s.text}>🔥 {streak} jour{streak > 1 ? 's' : ''} d’affilée</Text> : null}
        <Text style={s.text}>Reviens demain pour un nouveau défi.</Text>
      </View>
      {summary.results.map((item) => (
        <View key={item.position} style={s.card}>
          <Ionicons name={item.is_correct ? 'checkmark-circle' : 'close-circle'} size={22}
            color={item.is_correct ? colors.good : colors.bad} accessibilityLabel={item.is_correct ? 'Juste' : 'Faux'} />
          <View style={s.round}><game.Recap result={item} /></View>
          <Text style={s.roundPoints}>{item.points}</Text>
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  score: { alignItems: 'center', gap: 4, marginVertical: 20 },
  points: { color: colors.text, fontSize: 56, fontWeight: '900' },
  details: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 6 },
  xp: { color: colors.accent, fontSize: 20, fontWeight: '800' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
  round: { flex: 1, gap: 4 },
  roundPoints: { color: colors.muted, fontSize: 15, fontWeight: '700' },
});
