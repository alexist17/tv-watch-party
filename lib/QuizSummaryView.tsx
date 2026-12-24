import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { QuizSummary } from './quiz';
import { supabase } from './supabase';
import { colors } from './theme';

export function QuizSummaryView({ summary }: { summary: QuizSummary }) {
  const [streak, setStreak] = useState<number | null>(null);

  // La connexion du jour est déjà validée par le quiz : ceci ne fait que lire la série.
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
        <Text style={s.points}>{summary.score}/{summary.total}</Text>
        <Text style={s.xp}>+{summary.xp} XP</Text>
        {streak ? <Text style={s.text}>🔥 {streak} jour{streak > 1 ? 's' : ''} d’affilée</Text> : null}
        <Text style={s.text}>Revenez demain pour un nouveau quiz.</Text>
      </View>
      {summary.results.map((item) => (
        <View key={item.position} style={s.card}>
          <Ionicons name={item.is_correct ? 'checkmark-circle' : 'close-circle'} size={22}
            color={item.is_correct ? '#3ecf8e' : '#ff6b6b'} accessibilityLabel={item.is_correct ? 'Juste' : 'Faux'} />
          <View style={s.details}>
            <Text style={s.question}>{item.question}</Text>
            <Text style={s.text}>Réponse : {item.correct_answer}</Text>
            {!item.is_correct ? <Text style={s.text}>Vous : {item.your_answer ?? 'pas de réponse'}</Text> : null}
          </View>
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  score: { alignItems: 'center', gap: 6, marginVertical: 20 },
  points: { color: colors.text, fontSize: 52, fontWeight: '900' },
  xp: { color: colors.accent, fontSize: 20, fontWeight: '800' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: colors.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
  details: { flex: 1, gap: 4 },
  question: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '700' },
});
