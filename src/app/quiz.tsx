import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackButton } from '../../lib/BackButton';
import { LoadError } from '../../lib/LoadError';
import { fetchNextQuestion } from '../../lib/quiz';
import { QuizQuestionView } from '../../lib/QuizQuestionView';
import { QuizSummaryView } from '../../lib/QuizSummaryView';
import { colors } from '../../lib/theme';

export default function QuizScreen() {
  const [step, setStep] = useState<Awaited<ReturnType<typeof fetchNextQuestion>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Demande la question suivante, ou le score si la partie est finie.
  useEffect(() => {
    let active = true;
    setStep(null);
    setError(null);
    fetchNextQuestion()
      .then((found) => active && setStep(found))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [attempt]);

  const next = () => setAttempt(attempt + 1);

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      {error ? (
        <LoadError message={error} onRetry={next} />
      ) : !step ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          {step.status === 'question' ? (
            <QuizQuestionView key={`${step.day}-${step.position}`} question={step} onNext={next} />
          ) : step.status === 'finished' ? (
            <QuizSummaryView summary={step} />
          ) : (
            <Text style={s.text}>Pas de quiz aujourd’hui. Revenez demain !</Text>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loading: { flex: 1 },
  content: { padding: 20, paddingBottom: 40 },
  text: { color: colors.muted, fontSize: 16, textAlign: 'center', marginTop: 40 },
});
