import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LoadError } from '../../../lib/LoadError';
import { fetchQuizStatus } from '../../../lib/quiz';
import { colors } from '../../../lib/theme';

export default function Play() {
  const router = useRouter();
  const [quiz, setQuiz] = useState<Awaited<ReturnType<typeof fetchQuizStatus>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    fetchQuizStatus().then(setQuiz).catch((e: Error) => setError(e.message));
  }, []);

  // À chaque retour sur l'onglet : la partie a pu avancer, ou le jour changer.
  useFocusEffect(load);

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Jouer</Text>
        <View style={s.card}>
          <Text style={s.cardTitle}>Défi du jour</Text>
          {error ? (
            <LoadError message={error} onRetry={load} />
          ) : !quiz ? (
            <ActivityIndicator color={colors.accent} />
          ) : quiz.status === 'no_quiz' ? (
            <Text style={s.text}>Pas de quiz aujourd’hui. Revenez demain !</Text>
          ) : (
            <>
              <Text style={s.text}>
                {quiz.finished
                  ? `Votre score : ${quiz.score}/${quiz.total} · +${quiz.xp} XP\nRevenez demain pour un nouveau quiz.`
                  : quiz.started
                    ? `Partie en cours : ${quiz.answered} question${quiz.answered > 1 ? 's' : ''} sur ${quiz.total} jouée${quiz.answered > 1 ? 's' : ''}. Le chronomètre continue même si vous quittez.`
                    : '5 questions sur le cinéma et les séries, 20 secondes chacune. Un seul essai par jour, et le chronomètre ne s’arrête pas si vous quittez.'}
              </Text>
              <Pressable style={[s.button, quiz.finished && s.secondary]} accessibilityRole="button"
                onPress={() => router.push('/quiz')}>
                <Text style={s.buttonText}>
                  {quiz.finished ? 'Revoir mes réponses' : quiz.started ? 'Continuer' : 'Commencer'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, gap: 12 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.accent },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
